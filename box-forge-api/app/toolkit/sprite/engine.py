"""
Sprite Studio — 通用图集提取引擎
==================================
上传任意图片 -> 自动去背 -> 切分成独立透明 PNG。

自动选路:
  - 背景为单一纯色(色键/匀色)  -> 确定性 CV 抠图 (快, 无需模型)
        * 饱和主色(绿幕/蓝幕/红幕) -> 通道超出量 key, 去过渡光环, 护同色前景
        * 普通匀色(白/灰/任意)      -> 距离 + 边框 flood 连通性, 护内部同色孤岛
  - 背景复杂/照片                -> rembg matting 模型兜底
共用: despill 颜色解混去边缘污染 -> 形态学清理 -> 连通域切分。

依赖: numpy, scipy, Pillow  (rembg 仅 matting 路径需要, 缺失时优雅降级)
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from typing import Any

import numpy as np
from PIL import Image
from scipy import ndimage

from app.observability.logging import get_logger

logger = get_logger(__name__)


class MattingUnavailable(RuntimeError):  # noqa: N818
    """matting 路径不可用（未开启 / 缺 rembg / 缺模型）。"""


EPS = 1e-6


# --------------------------------------------------------------------------
# 参数
# --------------------------------------------------------------------------
@dataclass
class Params:
    method: str = "auto"  # auto | chroma | matting
    min_area: int = 800  # 丢弃小于此面积(像素)的连通块
    pad: int = 8  # 每个 sprite 裁切四周留白
    close_iter: int = 2  # 形态学闭运算迭代
    fill_holes: bool = True
    sensitivity: float = 1.0  # 抠图灵敏度微调 (>1 更激进去背, <1 更保守)
    matting_model: str = "isnet-general-use"
    max_side: int = 4096  # 超过则等比缩放以控内存/耗时


# --------------------------------------------------------------------------
# 背景分析 / 选路
# --------------------------------------------------------------------------
def _border_pixels(rgb: np.ndarray, w: int = 6) -> np.ndarray:
    return np.concatenate(
        [
            rgb[:w].reshape(-1, 3),
            rgb[-w:].reshape(-1, 3),
            rgb[:, :w].reshape(-1, 3),
            rgb[:, -w:].reshape(-1, 3),
        ]
    )


def analyze_background(rgb: np.ndarray) -> dict[str, Any]:
    """返回背景色、均匀度，并判定走色键还是 matting。"""
    border = _border_pixels(rgb)
    bg = np.median(border, axis=0)
    spread = float(np.mean(np.abs(border - bg)))  # 边框平均绝对偏差
    within = float((np.sqrt(((border - bg) ** 2).sum(-1)) < 25).mean())  # 贴近背景色比例
    uniform = spread < 14 and within > 0.85

    # 饱和主色判定: 某通道显著高于其余两通道
    order = np.argsort(bg)
    dom = int(order[-1])
    margin = float(bg[dom] - bg[order[-2]])
    saturated_primary = dom if (uniform and margin > 60) else None

    return {
        "bg": bg.tolist(),
        "spread": spread,
        "within": within,
        "uniform": bool(uniform),
        "saturated_channel": saturated_primary,  # 0=R 1=G 2=B 或 None
        "recommended": "chroma" if uniform else "matting",
    }


# --------------------------------------------------------------------------
# 色键抠图 (确定性)
# --------------------------------------------------------------------------
def _border_frame_mask(shape: tuple[int, ...], w: int = 4) -> np.ndarray:
    m = np.zeros(shape, bool)
    m[:w] = m[-w:] = m[:, :w] = m[:, -w:] = True
    return m


def alpha_chroma(
    rgb: np.ndarray, bg: np.ndarray, sat_channel: int | None, sensitivity: float = 1.0
) -> np.ndarray:
    """对单一纯色背景生成软 alpha。"""
    h, w, _ = rgb.shape
    if sat_channel is not None:
        # 饱和主色(绿幕等): 用"主通道超出其余两通道"的量做 key
        c = sat_channel
        others = [i for i in (0, 1, 2) if i != c]
        excess = rgb[..., c] - np.maximum(rgb[..., others[0]], rgb[..., others[1]])
        bg_excess = bg[c] - max(bg[others[0]], bg[others[1]])
        k_hi = bg_excess * 0.72 / sensitivity  # >= 此超出量算纯背景
        k_lo = bg_excess * 0.38 / sensitivity  # <= 此超出量算纯前景
        alpha = np.clip((k_hi - excess) / max(k_hi - k_lo, EPS), 0.0, 1.0)
    else:
        # 普通匀色背景: 距离 + 边框 flood 连通性 (护内部同色孤岛)
        dist = np.sqrt(((rgb - bg) ** 2).sum(-1))
        tol_lo = 18.0 / sensitivity
        tol_hi = (18.0 + 48.0) / sensitivity
        conf_bg = np.clip((tol_hi - dist) / max(tol_hi - tol_lo, EPS), 0.0, 1.0)
        seeds = (conf_bg > 0.5) & _border_frame_mask((h, w))
        region = ndimage.binary_propagation(seeds, mask=conf_bg > 0.12)
        alpha = np.where(region, 1.0 - conf_bg, 1.0)
    return alpha.astype(np.float32)  # type: ignore[no-any-return]


def despill_unmix(rgb: np.ndarray, alpha: np.ndarray, bg: np.ndarray) -> np.ndarray:
    """颜色解混去背景色污染: 观测 = a*fg + (1-a)*bg => fg = (obs-(1-a)*bg)/a。
    仅作用于 alpha<1 的过渡像素; 实心内部原样保留。"""
    a = alpha[..., None]
    fg = (rgb - (1.0 - a) * bg) / np.maximum(a, 0.15)  # 限幅防低 alpha 处放大噪声
    out = np.where((alpha < 0.999)[..., None], np.clip(fg, 0, 255), rgb)
    return out.astype(np.float32)


# --------------------------------------------------------------------------
# matting 抠图 (rembg)
# --------------------------------------------------------------------------
_REMBG_SESSION: dict[str, Any] = {}


def alpha_matting(rgb: np.ndarray, model: str = "isnet-general-use") -> np.ndarray:
    try:
        from rembg import new_session, remove
    except Exception as e:
        raise MattingUnavailable("matting 路径需要 rembg，但未安装") from e
    if model not in _REMBG_SESSION:
        try:
            _REMBG_SESSION[model] = new_session(model)
        except Exception as e:
            logger.warning("sprite_matting_session_failed", model=model, error=str(e))
            raise MattingUnavailable("matting 模型不可用") from e
    pil = Image.fromarray(rgb.astype(np.uint8), "RGB")
    out = remove(pil, session=_REMBG_SESSION[model])
    return np.asarray(out.convert("RGBA"))[..., 3].astype(np.float32) / 255.0


# --------------------------------------------------------------------------
# 连通域切分
# --------------------------------------------------------------------------
def split_sprites(rgb: np.ndarray, alpha: np.ndarray, p: Params) -> list[dict[str, Any]]:
    h, w, _ = rgb.shape
    solid = alpha > 0.5
    if p.close_iter > 0:
        solid = ndimage.binary_closing(solid, iterations=p.close_iter)
    if p.fill_holes:
        solid = ndimage.binary_fill_holes(solid)

    labels, _n = ndimage.label(solid, structure=np.ones((3, 3)))
    slices = ndimage.find_objects(labels)
    # 留白用于保留自己的软 alpha 边缘，不能把邻居（包括邻居软边）一起扩进来。
    # 以最近的实心组件划分归属；只删 labels != i 会漏掉 labels == 0 的邻居软边。
    owners = labels
    if _n > 1 and p.pad > 0:
        nearest = ndimage.distance_transform_edt(
            labels == 0, return_distances=False, return_indices=True
        )
        owners = labels[tuple(nearest)]
        del nearest
    sprites: list[dict[str, Any]] = []
    kept = 0
    for i, sl in enumerate(slices, start=1):
        if sl is None:
            continue
        comp_area = int((labels[sl] == i).sum())
        if comp_area < p.min_area:
            continue
        kept += 1
        ys, xs = sl
        y0 = max(0, ys.start - p.pad)
        y1 = min(h, ys.stop + p.pad)
        x0 = max(0, xs.start - p.pad)
        x1 = min(w, xs.stop + p.pad)
        a = alpha[y0:y1, x0:x1].copy()
        compmask = labels[y0:y1, x0:x1] == i
        # scipy 的 iterations=0 表示迭代到稳定，不能用它表达零留白。
        if p.pad > 0:
            compmask = ndimage.binary_dilation(compmask, iterations=p.pad)
            if _n > 1:
                compmask &= owners[y0:y1, x0:x1] == i
        a = a * compmask
        c = rgb[y0:y1, x0:x1]
        rgba = np.dstack([c, a * 255.0]).clip(0, 255).astype(np.uint8)
        sprites.append(
            {
                "index": kept,
                "bbox": [x0, y0, x1, y1],
                "area": comp_area,
                "rgba": rgba,
            }
        )
    return sprites


# --------------------------------------------------------------------------
# 顶层编排
# --------------------------------------------------------------------------
def _maybe_downscale(rgb: np.ndarray, max_side: int) -> tuple[np.ndarray, float]:
    h, w, _ = rgb.shape
    s = max(h, w)
    if s <= max_side:
        return rgb, 1.0
    f = max_side / s
    im = Image.fromarray(rgb.astype(np.uint8)).resize(
        (int(w * f), int(h * f)), Image.Resampling.LANCZOS
    )
    return np.asarray(im).astype(np.float32), f


def extract(
    image: Image.Image, p: Params | None = None, matting_enabled: bool = False
) -> dict[str, Any]:
    """主入口: PIL 图 + 参数 -> {info, alpha, out_rgb, sprites}。"""
    p = p or Params()
    rgb = np.asarray(image.convert("RGB")).astype(np.float32)
    rgb, scale = _maybe_downscale(rgb, p.max_side)

    info = analyze_background(rgb)
    method = p.method if p.method != "auto" else info["recommended"]
    bg = np.array(info["bg"], dtype=np.float32)

    if method == "matting":
        if not matting_enabled:
            raise MattingUnavailable("matting 未开启")
        alpha = alpha_matting(rgb, p.matting_model)
        out_rgb = rgb
    else:
        method = "chroma"
        alpha = alpha_chroma(rgb, bg, info["saturated_channel"], p.sensitivity)
        out_rgb = despill_unmix(rgb, alpha, bg)

    sprites = split_sprites(out_rgb, alpha, p)
    return {
        "info": {
            **info,
            "method_used": method,
            "matting_fallback": False,
            "scale": scale,
            "size": [rgb.shape[1], rgb.shape[0]],
            "count": len(sprites),
        },
        "alpha": alpha,
        "out_rgb": out_rgb,
        "sprites": sprites,
    }


# --------------------------------------------------------------------------
# 辅助: 编码 / 预览
# --------------------------------------------------------------------------
def rgb_to_rgba(rgb: np.ndarray) -> np.ndarray:
    a = np.full((*rgb.shape[:2], 1), 255, np.uint8)
    return np.concatenate([rgb.astype(np.uint8), a], axis=2)


def rgba_to_png_bytes(rgba: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, format="PNG")
    return buf.getvalue()


def checker_preview(out_rgb: np.ndarray, alpha: np.ndarray, cell: int = 16) -> np.ndarray:
    h, w = alpha.shape
    board = (np.indices((h, w)).sum(0) // cell) % 2
    chk = np.where(board[..., None] == 0, 235, 200).repeat(3, 2).astype(np.float32)
    a = alpha[..., None]
    return (chk * (1 - a) + out_rgb * a).clip(0, 255).astype(np.uint8)  # type: ignore[no-any-return]
