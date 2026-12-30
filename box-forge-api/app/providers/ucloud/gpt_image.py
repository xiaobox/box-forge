"""OpenAI GPT-Image 系（gpt-image-1 / 1.5 / 2 / 2.5 + edit 变体）。

走 OpenAI-compat /v1/images/generations；edit 变体走 /v1/images/edits 的 multipart
（multipart_edit=True）。Builder 由 _gpt_image_2_body 与 _gpt_image_edit_body 提供。
"""

from __future__ import annotations

from typing import Any

from app.providers.base import GenerationRequest
from app.providers.exceptions import INVALID_REQUEST, ProviderError
from app.providers.ucloud._common import ImageSlot, ModelEntry

GPT_IMAGE_2_DEATH_COMBO_MESSAGE = (
    "gpt-image-2 上游在 size=1024x1024 + quality=high 组合下系统性超时,"
    "请换其它分辨率(如 1536x1024)或降一档质量"
)


# 1024x1024 + high 的超时保护只适用于 gpt-image-2。
GPT_IMAGE_2_DEATH_COMBO_IDS = frozenset({"gpt-image-2", "gpt-image-2-edit"})
# 透明背景仅适用于 GPT Image 2 和 2.5。
GPT_IMAGE_TRANSPARENT_T2I_IDS = frozenset(
    {"gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"}
)
GPT_IMAGE_TRANSPARENT_EDIT_IDS = frozenset(
    {"gpt-image-2-edit", "gpt-image-2.5-flare-edit", "gpt-image-2.5-sunburst-edit"}
)
GPT_IMAGE_TRANSPARENT_IDS = GPT_IMAGE_TRANSPARENT_T2I_IDS | GPT_IMAGE_TRANSPARENT_EDIT_IDS
# moderation 仅由 2.5 系列透传。
GPT_IMAGE_2_5_IDS = frozenset(
    {
        "gpt-image-2.5-flare",
        "gpt-image-2.5-flare-edit",
        "gpt-image-2.5-sunburst",
        "gpt-image-2.5-sunburst-edit",
    }
)


def is_gpt_image_2_death_combo(model_id: str, params: dict[str, object]) -> bool:
    return (
        model_id in GPT_IMAGE_2_DEATH_COMBO_IDS
        and params.get("size") == "1024x1024"
        and params.get("quality") == "high"
    )


def _guard_gpt_image_2_death_combo(entry: ModelEntry, body: dict[str, Any]) -> None:
    """GPT Image 2 的文生和编辑共用同一后端，提前拒绝容易导致超时的参数组合。"""
    if (
        entry.backend_model_id == "gpt-image-2"
        and body.get("size") == "1024x1024"
        and body.get("quality") == "high"
    ):
        raise ProviderError(INVALID_REQUEST, GPT_IMAGE_2_DEATH_COMBO_MESSAGE)


def normalize_gpt_image_background(model_id: str, params: dict[str, Any]) -> dict[str, Any]:
    """透明背景固定 PNG；创建任务与 provider 共用，保持存储参数与请求一致。

    覆盖 GPT Image 2 与 2.5 两代（GPT_IMAGE_TRANSPARENT_IDS）；edit 变体另固定压缩 100。
    """
    normalized = dict(params)
    if model_id in GPT_IMAGE_TRANSPARENT_IDS and normalized.get("background") == "transparent":
        normalized["output_format"] = "png"
        if model_id in GPT_IMAGE_TRANSPARENT_EDIT_IDS:
            normalized["output_compression"] = 100
    return normalized


def _gpt_image_2_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """gpt-image-1 / 1.5 / 2 / 2.5：OpenAI 全套（n + size + quality；2.5 另透传 moderation）。"""
    p = normalize_gpt_image_background(entry.logical_id, req.params)
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "prompt": req.prompt,
        "n": int(p.get("n", 1)),
        "size": p.get("size", "1024x1024"),
    }
    if "quality" in p:
        body["quality"] = p["quality"]
    # transparent 显式传递，auto 省略以使用上游默认值。
    if entry.logical_id in GPT_IMAGE_TRANSPARENT_T2I_IDS and p.get("background") == "transparent":
        body["background"] = "transparent"
    if entry.logical_id in GPT_IMAGE_2_5_IDS and "moderation" in p:
        body["moderation"] = p["moderation"]
    # 用户显式选择优先透传；entry.default_params 仅作缺省兜底（之前只有 setdefault，
    # body 必然没这个 key → 用户选 jpeg/webp 被静默忽略，恒发默认 png）。
    if "output_format" in p:
        body["output_format"] = p["output_format"]
    if "output_compression" in p:
        body["output_compression"] = p["output_compression"]
    if "output_format" in entry.default_params:
        body.setdefault("output_format", entry.default_params["output_format"])
    if "output_compression" in entry.default_params:
        body.setdefault("output_compression", entry.default_params["output_compression"])
    _guard_gpt_image_2_death_combo(entry, body)
    return body


def _gpt_image_edit_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """OpenAI gpt-image edits（multipart）：body 描述非文件字段 + body["images"] 列出 URL。

    UCloudImageProvider 看到 entry.multipart_edit=True 会使用 input_assets 中已下载的
    raw_bytes 构造 multipart `image[]=...` 上传到 /v1/images/edits。
    """
    p = normalize_gpt_image_background(entry.logical_id, req.params)
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "prompt": req.prompt,
        "n": int(p.get("n", 1)),
        "size": p.get("size", "1024x1024"),
    }
    if "quality" in p:
        body["quality"] = p["quality"]
    # 透明编辑结果使用 RGBA PNG。
    if entry.logical_id in GPT_IMAGE_TRANSPARENT_EDIT_IDS and p.get("background") == "transparent":
        body.update(background="transparent", output_format="png", output_compression=100)
    if entry.logical_id in GPT_IMAGE_2_5_IDS and "moderation" in p:
        body["moderation"] = p["moderation"]
    _guard_gpt_image_2_death_combo(entry, body)

    if not entry.image_input_slots:
        raise ValueError("gpt-image edit entry must declare 1 multi-bag slot")
    slot = entry.image_input_slots[0]
    images: list[str] = []
    for i in range(slot.max_count):
        if i < len(req.input_assets) and req.input_assets[i].presigned_url:
            images.append(req.input_assets[i].presigned_url)
    if not images:
        if slot.required:
            raise ValueError(f"gpt-image edit requires '{slot.key}' (at least 1 image)")
    else:
        body["images"] = images
    return body


# ---------- ModelEntry 行 ----------

ENTRY_GPT_IMAGE_2 = ModelEntry(
    logical_id="gpt-image-2",
    backend_model_id="gpt-image-2",
    kind="text_to_image",
    display_name="GPT Image 2 (OpenAI)",
    description=(
        "OpenAI 旗舰 GPT Image 2 文生图。任意分辨率、一次 1 - 4 张；"
        "画质三档（标准 / 精细 / 高清）。"
    ),
    supported_params={
        # 文档支持 n=1~10,但平台 GenerationService 硬限 1..4 (设计稿 MVP 批量)
        "n": [1, 2, 3, 4],
        # 文档推荐 6 个分辨率(支持任意 16 倍数 ≤3840px ≤3:1)。这里覆盖正方/竖屏/横屏 +
        # 16:9 横屏 2048x1152 + 9:16 竖屏 2160x3840 (游戏美术常用比例)。
        # 注:1024x1024 + quality=high 上游死循环,前端 PromptForm 联动 disable
        # + _gpt_image_2_body guard 双层拦截,见该 builder 的死亡组合注释。
        "size": [
            "1024x1024",
            "1024x1536",
            "1536x1024",
            "2048x2048",
            "2048x1152",
            "2160x3840",
        ],
        "quality": ["low", "medium", "high"],
        "output_format": ["png", "jpeg"],
        "background": ["auto", "transparent"],
    },
    # default size = 1536x1024 而非 supported_params[0]=1024x1024:后者在 quality=high
    # 时是死亡组合,默认横屏可保证用户不主动改 chip 也跑得通(2026-05-22 实证)。
    default_params={
        "size": "1536x1024",
        "output_format": "png",
        "output_compression": 100,
        "background": "auto",
    },
    image_body_builder=_gpt_image_2_body,
)

ENTRY_GPT_IMAGE_1_5 = ModelEntry(
    logical_id="gpt-image-1.5",
    backend_model_id="gpt-image-1.5",
    kind="text_to_image",
    display_name="GPT Image 1.5 (OpenAI)",
    description="OpenAI GPT Image 1.5。比上一代速度快约 4 倍、成本降约 20%；性价比方案。",
    supported_params={
        "n": [1, 2, 3, 4],
        "size": ["1024x1024", "1024x1536", "1536x1024"],
        "quality": ["low", "medium", "high"],
        "output_format": ["png", "jpeg", "webp"],
    },
    default_params={"output_format": "png"},
    image_body_builder=_gpt_image_2_body,  # 同 OpenAI 形态
)

ENTRY_GPT_IMAGE_2_EDIT = ModelEntry(
    logical_id="gpt-image-2-edit",
    backend_model_id="gpt-image-2",
    kind="text_to_image",
    display_name="GPT Image 2（带参考图）",
    description="OpenAI GPT Image 2 带参考图。1 - 4 张参考图按提示词编辑 / 扩图 / 风格化。",
    supported_params={
        "n": [1, 2, 3, 4],
        # 与 ENTRY_GPT_IMAGE_2(t2i)同 6 档(2026-05-25 实测 edit 端
        # 2048x1152 / 2160x3840 / 2048x2048 三档新分辨率上游接受并 succeeded);
        # 1024x1024 + quality=high 仍是死亡组合,详见 ENTRY_GPT_IMAGE_2 同段注释。
        "size": [
            "1024x1024",
            "1024x1536",
            "1536x1024",
            "2048x2048",
            "2048x1152",
            "2160x3840",
        ],
        "quality": ["low", "medium", "high"],
        "background": ["auto", "transparent"],
    },
    # default size = 1536x1024,避开 1024x1024+high 死亡组合,详见 ENTRY_GPT_IMAGE_2。
    default_params={"size": "1536x1024", "background": "auto"},
    image_body_builder=_gpt_image_edit_body,
    image_input_slots=(
        ImageSlot(
            key="images",
            label="参考图",
            required=True,
            description="拖拽或点击上传，最多 4 张；首张必传。",
            max_count=4,
        ),
    ),
    multipart_edit=True,
)

ENTRY_GPT_IMAGE_1_5_EDIT = ModelEntry(
    logical_id="gpt-image-1.5-edit",
    backend_model_id="gpt-image-1.5",
    kind="text_to_image",
    display_name="GPT Image 1.5（带参考图）",
    description="OpenAI GPT Image 1.5 带参考图。1 - 4 张参考图融合编辑；性价比方案。",
    supported_params={
        "n": [1, 2, 3, 4],
        "size": ["1024x1024", "1024x1536", "1536x1024"],
        # doc: edit 也接受 quality（与 gpt-image-2-edit 对齐）
        "quality": ["low", "medium", "high"],
    },
    default_params={},
    image_body_builder=_gpt_image_edit_body,
    image_input_slots=(
        ImageSlot(
            key="images",
            label="参考图",
            required=True,
            description="拖拽或点击上传，最多 4 张；首张必传。",
            max_count=4,
        ),
    ),
    multipart_edit=True,
)

ENTRY_GPT_IMAGE_1 = ModelEntry(
    logical_id="gpt-image-1",
    backend_model_id="gpt-image-1",
    kind="text_to_image",
    display_name="GPT Image 1 (OpenAI)",
    description="OpenAI GPT Image 上一代。仅兼容老作品复用；新作品请用 1.5 / 2。",
    supported_params={
        "n": [1, 2, 3, 4],
        "size": ["1024x1024", "1024x1536", "1536x1024"],
        "quality": ["low", "medium", "high"],
        "output_format": ["png", "jpeg"],
    },
    default_params={"output_format": "png"},
    image_body_builder=_gpt_image_2_body,
)


# ---------- GPT Image 2.5（2026-09-16，spec 2026-09-16-gpt-image-2-5-integration-design）----------
#
# 两款变体 OpenAPI 定义逐字相同，只在定位上不同（Flare：细节 / 提示词遵循 / 透明背景；
# Sunburst：色彩动态范围 / 对比度 / 光影）。四条 entry 由两个工厂生成，保证参数面一致。

# 预设尺寸采用 16 的倍数，最长边不超过 3840，宽高比不超过 3:1。
_GPT_IMAGE_2_5_SIZES = [
    "1024x1024",
    "1024x1536",
    "1536x1024",
    "2048x2048",
    "2048x1152",
    "2560x1440",
    "2160x3840",
    "3840x2160",
]
# xhigh 和 max 均可用，auto 对应 low，故不重复展示。
_GPT_IMAGE_2_5_QUALITIES = ["low", "medium", "high", "xhigh", "max"]
# 默认使用 medium 质量。
_GPT_IMAGE_2_5_T2I_DEFAULTS: dict[str, Any] = {
    "size": "1536x1024",
    "quality": "medium",
    "output_format": "png",
    "output_compression": 100,
    "background": "auto",
    "moderation": "low",
}
_GPT_IMAGE_2_5_EDIT_DEFAULTS: dict[str, Any] = {
    "size": "1536x1024",
    "quality": "medium",
    "background": "auto",
    "moderation": "low",
}


def _gpt_image_2_5_t2i_entry(*, logical_id: str, display_name: str, description: str) -> ModelEntry:
    return ModelEntry(
        logical_id=logical_id,
        backend_model_id=logical_id,
        kind="text_to_image",
        display_name=display_name,
        description=description,
        supported_params={
            "n": [1, 2, 3, 4],
            "size": list(_GPT_IMAGE_2_5_SIZES),
            "quality": list(_GPT_IMAGE_2_5_QUALITIES),
            "output_format": ["png", "jpeg"],
            "background": ["auto", "transparent"],
        },
        default_params=dict(_GPT_IMAGE_2_5_T2I_DEFAULTS),
        image_body_builder=_gpt_image_2_body,
    )


def _gpt_image_2_5_edit_entry(
    *, logical_id: str, backend_model_id: str, display_name: str, description: str
) -> ModelEntry:
    return ModelEntry(
        logical_id=logical_id,
        backend_model_id=backend_model_id,
        kind="text_to_image",
        display_name=display_name,
        description=description,
        supported_params={
            "n": [1, 2, 3, 4],
            "size": list(_GPT_IMAGE_2_5_SIZES),
            "quality": list(_GPT_IMAGE_2_5_QUALITIES),
            "background": ["auto", "transparent"],
        },
        default_params=dict(_GPT_IMAGE_2_5_EDIT_DEFAULTS),
        image_body_builder=_gpt_image_edit_body,
        image_input_slots=(
            ImageSlot(
                key="images",
                label="参考图",
                required=True,
                description="拖拽或点击上传，最多 4 张；首张必传。",
                max_count=4,
            ),
        ),
        multipart_edit=True,
    )


ENTRY_GPT_IMAGE_2_5_FLARE = _gpt_image_2_5_t2i_entry(
    logical_id="gpt-image-2.5-flare",
    display_name="GPT Image 2.5 Flare (OpenAI)",
    description=(
        "OpenAI GPT Image 2.5 Flare 文生图。细节与提示词还原更强、透明背景出色；"
        "画质五档、最高 4K，一次 1 - 4 张。"
    ),
)

ENTRY_GPT_IMAGE_2_5_SUNBURST = _gpt_image_2_5_t2i_entry(
    logical_id="gpt-image-2.5-sunburst",
    display_name="GPT Image 2.5 Sunburst (OpenAI)",
    description=(
        "OpenAI GPT Image 2.5 Sunburst 文生图。色彩动态范围、对比度与光影质感更强；"
        "画质五档、最高 4K，一次 1 - 4 张。"
    ),
)

ENTRY_GPT_IMAGE_2_5_FLARE_EDIT = _gpt_image_2_5_edit_entry(
    logical_id="gpt-image-2.5-flare-edit",
    backend_model_id="gpt-image-2.5-flare",
    display_name="GPT Image 2.5 Flare（带参考图）",
    description=(
        "OpenAI GPT Image 2.5 Flare 带参考图。1 - 4 张参考图按提示词编辑 / 合成 / 风格化，"
        "支持透明背景。"
    ),
)

ENTRY_GPT_IMAGE_2_5_SUNBURST_EDIT = _gpt_image_2_5_edit_entry(
    logical_id="gpt-image-2.5-sunburst-edit",
    backend_model_id="gpt-image-2.5-sunburst",
    display_name="GPT Image 2.5 Sunburst（带参考图）",
    description=(
        "OpenAI GPT Image 2.5 Sunburst 带参考图。1 - 4 张参考图按提示词编辑 / 合成 / 风格化，"
        "光影质感更强。"
    ),
)
