"""app/infra/thumbnails.py — 缩略图生成纯 helper。

两个同步函数，bytes-in bytes-out，无 I/O 副作用。
worker 通过 loop.run_in_executor 调用（Task 3 负责）。
"""

from __future__ import annotations

import io
import json
import math
import subprocess
import tempfile
from dataclasses import dataclass
from fractions import Fraction

from PIL import Image, ImageOps, UnidentifiedImageError

# 900px WebP 卡片预览(2026-06-09 卡片加载优化 §6.3)。即梦实测卡片 ~900 box WebP,
# median 27KB。DPR3 屏嫌软可调 1024;字节偏大可降 quality。
CARD_MAX_DIM = 900
CARD_WEBP_QUALITY = 80
CARD_VIDEO_FRAME_QUALITY = 78
VIDEO_METADATA_PROBE_VERSION_KEY = "video_metadata_probe_version"
VIDEO_METADATA_PROBE_VERSION = 1


@dataclass(frozen=True)
class VideoMetadata:
    """Metadata read from one video stream/format ffprobe invocation."""

    width: int | None
    height: int | None
    duration_seconds: float | None
    frame_rate: float | None


class VideoMetadataUnreadableError(ValueError):
    """The supplied bytes are not a video ffprobe can read."""


def _decode_resize_flatten(blob: bytes, max_dim: int) -> Image.Image:
    """解码 → thumbnail(max_dim 内,保比例,不放大) → RGBA/P/LA 合白底转 RGB。

    jpeg / webp 编码共享这一段。

    Raises:
        ValueError: blob 无法被 PIL 解析。
    """
    try:
        img: Image.Image = Image.open(io.BytesIO(blob))
        img.load()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as exc:
        raise ValueError(f"无法解析图片 blob: {exc}") from exc

    # 手机竖拍 / 部分上游 JPEG 带 EXIF Orientation(存储方向 ≠ 显示方向)。浏览器渲染
    # 原图时按 EXIF 旋转,而缩略图 re-encode 后不携带 EXIF——不先转置像素,竖图缩略图
    # 会横躺 90°。exif_transpose 按 tag 旋转像素并清掉 orientation,无 tag 时为 no-op。
    img = ImageOps.exif_transpose(img)

    img.thumbnail((max_dim, max_dim))

    if img.mode in ("RGBA", "LA", "PA") or (img.mode == "P" and "transparency" in img.info):
        src: Image.Image = img.convert("RGBA") if img.mode == "P" else img
        background = Image.new("RGB", src.size, (255, 255, 255))
        mask = src.split()[-1] if src.mode.endswith("A") else None
        background.paste(src, mask=mask)
        return background
    if img.mode != "RGB":
        return img.convert("RGB")
    return img


def resize_image_to_jpeg(blob: bytes, max_dim: int = 400) -> bytes:
    """将图片 blob 缩放到 max_dim×max_dim 以内并编码为 JPEG。

    - 保持原始宽高比（thumbnail 算法）
    - RGBA / 带 alpha 的模式先合并到白色背景再编码
    - quality=75 optimize=True 压缩

    Args:
        blob: 原始图片 bytes（PNG/JPEG/WebP/GIF/BMP 等 PIL 支持的格式）。
        max_dim: 输出长边最大像素数，默认 400。

    Returns:
        JPEG bytes。

    Raises:
        ValueError: blob 无法被 PIL 解析（格式不支持或数据损坏）。
    """
    rgb = _decode_resize_flatten(blob, max_dim)
    out = io.BytesIO()
    rgb.save(out, format="JPEG", quality=75, optimize=True)
    return out.getvalue()


def resize_image_to_webp(
    blob: bytes, max_dim: int = CARD_MAX_DIM, quality: int = CARD_WEBP_QUALITY
) -> bytes:
    """将图片 blob 缩放到 max_dim×max_dim 以内并编码为 WebP(卡片高清预览层)。

    与 resize_image_to_jpeg 同样保比例、不放大、RGBA 合白底;格式换 WebP。
    900px 下 WebP 比 JPEG 同观感约省 25-35%(设计 §4.1)。method 用 Pillow 默认。

    Args:
        blob: 原始图片 bytes。
        max_dim: 输出长边最大像素数,默认 900。
        quality: WebP 质量,默认 80。

    Returns:
        WebP bytes。

    Raises:
        ValueError: blob 无法被 PIL 解析。
    """
    rgb = _decode_resize_flatten(blob, max_dim)
    out = io.BytesIO()
    rgb.save(out, format="WEBP", quality=quality)
    return out.getvalue()


def extract_video_first_frame_jpeg(blob: bytes, max_dim: int = 400) -> bytes:
    """将视频 blob 通过 ffmpeg 提取第一帧，输出 JPEG bytes。

    Args:
        blob: 视频文件 bytes（mp4/webm/mov 等 ffmpeg 支持的格式）。
        max_dim: 输出帧长边最大像素数，默认 400。

    Returns:
        JPEG bytes（第一帧）。

    Raises:
        RuntimeError: ffmpeg 返回非零退出码（视频损坏 / 不支持的编码）。
        TimeoutError: ffmpeg 子进程超过 30 秒未完成。
    """
    scale_filter = (
        f"scale='min({max_dim},iw)':'min({max_dim},ih)':force_original_aspect_ratio=decrease"
    )
    # mp4 的 moov atom 通常在文件末尾(AstraFlow/Veo 等上游产物的标准布局),
    # 通过 stdin pipe (pipe:0) 时 libavformat 无法 seek 回尾部 demux,
    # 报 "stream X partial file" / "Could not open encoder before EOF" / 退出码 1 或 183。
    # 改用临时文件让 ffmpeg 通过 file path 读,可 seek 任意位置。
    with tempfile.NamedTemporaryFile(suffix=".bin") as tmp:
        tmp.write(blob)
        tmp.flush()
        cmd = [
            "ffmpeg",
            "-i",
            tmp.name,
            "-vf",
            scale_filter,
            "-frames:v",
            "1",
            "-q:v",
            "5",
            "-f",
            "image2",
            "-vcodec",
            "mjpeg",
            "pipe:1",
        ]
        try:
            proc = subprocess.run(  # noqa: S603
                cmd,
                capture_output=True,
                timeout=30,
            )
        except subprocess.TimeoutExpired as exc:
            raise TimeoutError("ffmpeg 抽帧超时（>30s）") from exc

    if proc.returncode != 0:
        stderr_snippet = proc.stderr[-500:].decode(errors="replace")
        raise RuntimeError(f"ffmpeg 退出码 {proc.returncode}: {stderr_snippet}")

    return proc.stdout


def extract_video_first_frame_webp(
    blob: bytes, max_dim: int = CARD_MAX_DIM, quality: int = CARD_VIDEO_FRAME_QUALITY
) -> bytes:
    """抽视频首帧并输出 WebP(卡片高清 poster 层)。

    复用 extract_video_first_frame_jpeg 的 mjpeg 抽帧(tempfile,规避 moov-at-end
    不可 seek),再用 PIL 转 WebP —— WebP 编码只依赖 Pillow 一处,**不让 ffmpeg
    直出 webp**(不赌 debian ffmpeg 的 libwebp 支持,见设计 §6.3)。

    Raises:
        RuntimeError / TimeoutError: ffmpeg 抽帧失败(同 extract_video_first_frame_jpeg)。
        ValueError: 抽出的帧无法被 PIL 解析。
    """
    frame_jpeg = extract_video_first_frame_jpeg(blob, max_dim=max_dim)
    return resize_image_to_webp(frame_jpeg, max_dim=max_dim, quality=quality)


def extract_video_derivatives(
    blob: bytes,
    *,
    thumb_max_dim: int = 400,
    card_max_dim: int = CARD_MAX_DIM,
    card_quality: int = CARD_VIDEO_FRAME_QUALITY,
) -> tuple[bytes, bytes]:
    """一次 ffmpeg 抽 card_max_dim 首帧，派生 (thumb JPEG, card WebP)。

    此前 thumb / card 各自独立调用 extract_video_first_frame_jpeg /
    extract_video_first_frame_webp,同一个 mp4 写两次 tempfile + 跑两次 ffmpeg
    demux(perf overhaul 2026-07-07 spec §5.1-5)。合并成一次抽帧,省一半
    ffmpeg CPU；两个产物各自独立走 PIL 编码(resize_image_to_jpeg /
    resize_image_to_webp)。

    这是一个原子的便利封装：任一步失败(抽帧或任一编码)整体抛出，不返回部分结果。
    `_persist_asset_derivative` 的生产热路径(app/workers/jobs/persist.py)出于
    "thumb 编码失败不牵连 card、反之亦然"的独立性要求，改为直接调用本函数内部同样
    的三个原语(先共享一次 extract_video_first_frame_jpeg,再各自独立走
    resize_image_to_jpeg / resize_image_to_webp)，而不是整体调用本函数——两条路径
    共用同一份 ffmpeg CPU 节省，但生产路径保留了更细的失败隔离粒度。本函数作为对外
    的简单入口保留(测试直接覆盖；未来若有调用方不需要那份隔离粒度可直接复用)。

    Raises:
        RuntimeError / TimeoutError: ffmpeg 抽帧失败(同 extract_video_first_frame_jpeg，
            会同时影响 thumb + card——与旧行为"两次独立抽帧都会失败"语义等价)。
        ValueError: 抽出的帧或任一编码步骤无法被 PIL 解析/编码。
    """
    frame_jpeg = extract_video_first_frame_jpeg(blob, max_dim=card_max_dim)
    thumb_bytes = resize_image_to_jpeg(frame_jpeg, max_dim=thumb_max_dim)
    card_bytes = resize_image_to_webp(frame_jpeg, max_dim=card_max_dim, quality=card_quality)
    return thumb_bytes, card_bytes


def probe_video_metadata(blob: bytes) -> VideoMetadata:
    """Read dimensions, duration and fps with one seekable ffprobe invocation."""
    with tempfile.NamedTemporaryFile(suffix=".bin") as tmp:
        tmp.write(blob)
        tmp.flush()
        cmd = [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height,avg_frame_rate:format=duration",
            "-of",
            "json",
            tmp.name,
        ]
        try:
            proc = subprocess.run(  # noqa: S603
                cmd,
                capture_output=True,
                text=True,
                timeout=15,
            )
        except subprocess.TimeoutExpired as exc:
            raise TimeoutError("ffprobe 读取视频元数据超时（>15s）") from exc

    if proc.returncode != 0:
        stderr_snippet = proc.stderr[-500:]
        raise VideoMetadataUnreadableError(f"ffprobe 退出码 {proc.returncode}: {stderr_snippet}")
    try:
        payload = json.loads(proc.stdout)
    except (TypeError, json.JSONDecodeError) as exc:
        raise RuntimeError("ffprobe 返回了无法解析的视频元数据") from exc

    streams = payload.get("streams") if isinstance(payload, dict) else None
    stream = streams[0] if isinstance(streams, list) and streams else {}
    if not isinstance(stream, dict):
        stream = {}
    raw_format = payload.get("format") if isinstance(payload, dict) else None
    video_format = raw_format if isinstance(raw_format, dict) else {}

    def _positive_int(value: object) -> int | None:
        if not isinstance(value, int) or isinstance(value, bool):
            return None
        return value if value > 0 else None

    def _positive_float(value: object) -> float | None:
        try:
            parsed = float(value)  # type: ignore[arg-type]
        except (TypeError, ValueError):
            return None
        return parsed if math.isfinite(parsed) and parsed > 0 else None

    raw_frame_rate = stream.get("avg_frame_rate")
    try:
        frame_rate = float(Fraction(str(raw_frame_rate)))
    except (ValueError, ZeroDivisionError):
        frame_rate = None
    if frame_rate is not None and (not math.isfinite(frame_rate) or frame_rate <= 0):
        frame_rate = None

    return VideoMetadata(
        width=_positive_int(stream.get("width")),
        height=_positive_int(stream.get("height")),
        duration_seconds=_positive_float(video_format.get("duration")),
        frame_rate=frame_rate,
    )


def probe_video_duration_seconds(blob: bytes) -> float | None:
    """通过 ffprobe 读取视频文件时长，读不到时返回 None。"""
    with tempfile.NamedTemporaryFile(suffix=".bin") as tmp:
        tmp.write(blob)
        tmp.flush()
        cmd = [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            tmp.name,
        ]
        try:
            proc = subprocess.run(  # noqa: S603
                cmd,
                capture_output=True,
                text=True,
                timeout=15,
            )
        except subprocess.TimeoutExpired as exc:
            raise TimeoutError("ffprobe 读取视频时长超时（>15s）") from exc

    if proc.returncode != 0:
        stderr_snippet = proc.stderr[-500:]
        raise RuntimeError(f"ffprobe 退出码 {proc.returncode}: {stderr_snippet}")
    raw = proc.stdout.strip()
    if not raw:
        return None
    try:
        duration = float(raw)
    except ValueError:
        return None
    return duration if math.isfinite(duration) and duration > 0 else None


def probe_video_frame_rate(blob: bytes) -> float | None:
    """通过 ffprobe 读取第一路视频流的平均帧率，读不到时返回 None。"""
    with tempfile.NamedTemporaryFile(suffix=".bin") as tmp:
        tmp.write(blob)
        tmp.flush()
        cmd = [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=avg_frame_rate",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            tmp.name,
        ]
        try:
            proc = subprocess.run(  # noqa: S603
                cmd,
                capture_output=True,
                text=True,
                timeout=15,
            )
        except subprocess.TimeoutExpired as exc:
            raise TimeoutError("ffprobe 读取视频帧率超时（>15s）") from exc

    if proc.returncode != 0:
        stderr_snippet = proc.stderr[-500:]
        raise RuntimeError(f"ffprobe 退出码 {proc.returncode}: {stderr_snippet}")
    raw = proc.stdout.strip()
    if not raw:
        return None
    try:
        frame_rate = float(Fraction(raw))
    except (ValueError, ZeroDivisionError):
        return None
    return frame_rate if math.isfinite(frame_rate) and frame_rate > 0 else None


def probe_audio_duration_seconds(blob: bytes) -> float | None:
    """通过 ffprobe 读取音频文件时长，读不到时返回 None（同 probe_video_duration_seconds）。

    落盘理由：tempfile 而非 stdin pipe——mp4 moov-at-end 不可 seek 的教训对音频容器
    同样成立（wav/flac 也可能需要 seek），走 file path 让 ffprobe 可任意 seek
    （兼容性约束）。
    """
    with tempfile.NamedTemporaryFile(suffix=".bin") as tmp:
        tmp.write(blob)
        tmp.flush()
        cmd = [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            tmp.name,
        ]
        try:
            proc = subprocess.run(  # noqa: S603
                cmd,
                capture_output=True,
                text=True,
                timeout=15,
            )
        except subprocess.TimeoutExpired as exc:
            raise TimeoutError("ffprobe 读取音频时长超时（>15s）") from exc

    if proc.returncode != 0:
        stderr_snippet = proc.stderr[-500:]
        raise RuntimeError(f"ffprobe 退出码 {proc.returncode}: {stderr_snippet}")
    raw = proc.stdout.strip()
    if not raw:
        return None
    try:
        duration = float(raw)
    except ValueError:
        return None
    return duration if math.isfinite(duration) and duration > 0 else None
