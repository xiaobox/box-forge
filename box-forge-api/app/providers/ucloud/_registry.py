"""UCloud 模型注册表 — `MODELS` 列表 + 公共查找函数。

从 `__init__.py` 拆出，让 `__init__.py` 专注做 re-export 表面。本模块**只**负责
组装 MODELS（顺序敏感，下游 tests / SLA benchmark 依赖位置）以及暴露
`list_enabled` / `get_by_logical_id`。

修改本表前先确认下游不依赖 MODELS[i] 这种位置语义。
"""

from __future__ import annotations

from dataclasses import replace
from typing import Literal

from app.providers.ucloud._common import ModelEntry, PromptPolicy
from app.providers.ucloud.doubao import (
    ENTRY_DOUBAO_SEEDANCE_1_5_PRO_I2V,
    ENTRY_DOUBAO_SEEDANCE_1_5_PRO_T2V,
    ENTRY_DOUBAO_SEEDANCE_2_0_I2V,
    ENTRY_DOUBAO_SEEDANCE_2_0_R2V,
    ENTRY_DOUBAO_SEEDANCE_2_0_T2V,
    ENTRY_DOUBAO_SEEDREAM,
    ENTRY_DOUBAO_SEEDREAM_5_0,
    ENTRY_DOUBAO_SEEDREAM_5_0_EDIT,
    ENTRY_DOUBAO_SEEDREAM_EDIT,
)
from app.providers.ucloud.flux import (
    ENTRY_FLUX_1_DEV,
    ENTRY_FLUX_1_DEV_EDIT,
    ENTRY_FLUX_2_PRO,
    ENTRY_FLUX_2_PRO_MULTI,
    ENTRY_FLUX_KONTEXT_MAX,
    ENTRY_FLUX_KONTEXT_MAX_MULTI,
    ENTRY_FLUX_KONTEXT_PRO,
    ENTRY_FLUX_KONTEXT_PRO_MULTI,
    ENTRY_FLUX_PRO_1_1,
    ENTRY_FLUX_PRO_1_1_EDIT,
)
from app.providers.ucloud.gemini import (
    ENTRY_GEMINI_3_1_FLASH_IMAGE_PREVIEW,
    ENTRY_GEMINI_3_1_FLASH_IMAGE_PREVIEW_EDIT,
    ENTRY_GEMINI_3_PRO_IMAGE,
    ENTRY_GEMINI_3_PRO_IMAGE_EDIT,
    ENTRY_GEMINI_OMNI_FLASH_EDIT,
)
from app.providers.ucloud.gpt_image import (
    ENTRY_GPT_IMAGE_1,
    ENTRY_GPT_IMAGE_1_5,
    ENTRY_GPT_IMAGE_1_5_EDIT,
    ENTRY_GPT_IMAGE_2,
    ENTRY_GPT_IMAGE_2_5_FLARE,
    ENTRY_GPT_IMAGE_2_5_FLARE_EDIT,
    ENTRY_GPT_IMAGE_2_5_SUNBURST,
    ENTRY_GPT_IMAGE_2_5_SUNBURST_EDIT,
    ENTRY_GPT_IMAGE_2_EDIT,
)
from app.providers.ucloud.hailuo import (
    ENTRY_HAILUO_02,
    ENTRY_HAILUO_02_I2V,
    ENTRY_HAILUO_2_3_FAST,
    ENTRY_HAILUO_2_3_I2V,
    ENTRY_HAILUO_2_3_T2V,
    ENTRY_HAILUO_H3_I2V,
    ENTRY_HAILUO_H3_MAX_I2V,
    ENTRY_HAILUO_H3_MAX_T2V,
    ENTRY_HAILUO_H3_R2V,
    ENTRY_HAILUO_H3_T2V,
)
from app.providers.ucloud.index_tts import ENTRY_INDEX_TTS_2
from app.providers.ucloud.kling import (
    ENTRY_KLING_O1,
    ENTRY_KLING_O1_I2V,
    ENTRY_KLING_O3,
    ENTRY_KLING_V2_6_I2V,
    ENTRY_KLING_V2_6_T2V,
    ENTRY_KLING_V3,
    ENTRY_KLING_V3_I2V,
)
from app.providers.ucloud.minimax_speech import (
    ENTRY_SPEECH_02_HD,
    ENTRY_SPEECH_02_TURBO,
    ENTRY_SPEECH_2_6_HD,
    ENTRY_SPEECH_2_6_TURBO,
    ENTRY_SPEECH_2_8_HD,
    ENTRY_SPEECH_2_8_TURBO,
)
from app.providers.ucloud.qwen_image import (
    ENTRY_QWEN_IMAGE,
    ENTRY_QWEN_IMAGE_3,
    ENTRY_QWEN_IMAGE_3_EDIT,
    ENTRY_QWEN_IMAGE_3_PRO,
    ENTRY_QWEN_IMAGE_3_PRO_EDIT,
    ENTRY_QWEN_IMAGE_EDIT,
)
from app.providers.ucloud.qwen_tts import ENTRY_QWEN3_TTS_FLASH
from app.providers.ucloud.sora import (
    ENTRY_SORA_2_I2V,
    ENTRY_SORA_2_T2V,
)
from app.providers.ucloud.stepfun import ENTRY_STEP1X_EDIT
from app.providers.ucloud.text_models import ENTRY_GEMINI_3_8_FLASH, ENTRY_QWEN3_7_PLUS
from app.providers.ucloud.veo import (
    ENTRY_VEO_3_1_FAST_GENERATE_001,
    ENTRY_VEO_3_1_GENERATE_001,
    ENTRY_VEO_3_1_I2V,
)
from app.providers.ucloud.vidu import (
    ENTRY_VIDU_I2V,
    ENTRY_VIDU_LIP_SYNC,
    ENTRY_VIDU_START_END,
    ENTRY_VIDU_T2V,
)
from app.providers.ucloud.wan import (
    ENTRY_HAPPYHORSE_I2V,
    ENTRY_HAPPYHORSE_T2V,
    ENTRY_WAN_2_2_I2V,
    ENTRY_WAN_2_5_I2V,
    ENTRY_WAN_2_5_T2V,
    ENTRY_WAN_2_6_I2V,
    ENTRY_WAN_2_6_T2V,
    ENTRY_WAN_2_7_I2V,
    ENTRY_WAN_2_7_IMAGE,
    ENTRY_WAN_2_7_IMAGE_EDIT,
    ENTRY_WAN_2_7_IMAGE_PRO,
    ENTRY_WAN_2_7_IMAGE_PRO_EDIT,
    ENTRY_WAN_2_7_R2V,
    ENTRY_WAN_2_7_T2V,
    ENTRY_WAN_2_7_VIDEOEDIT,
    ENTRY_WAN_3_0_I2V,
    ENTRY_WAN_3_0_R2V,
    ENTRY_WAN_3_0_T2V,
)

# ---------- MODELS 注册表 ----------
#
# 顺序与拆分前完全一致；test_models_table_nonempty_and_unique 与 SLA benchmark
# 都按这个顺序假设。改顺序前先确认下游不依赖 MODELS[i] 这种位置语义。

MODELS: list[ModelEntry] = [
    # =========== Image: 4 强代表（全 OpenAI-兼容；Gemini/Flux 推 Phase 5 加 adapter）===========
    ENTRY_GPT_IMAGE_2,
    ENTRY_GPT_IMAGE_2_5_FLARE,
    ENTRY_GPT_IMAGE_2_5_SUNBURST,
    ENTRY_GPT_IMAGE_1_5,
    ENTRY_QWEN_IMAGE,
    ENTRY_DOUBAO_SEEDREAM,
    # =========== Video: 6 强代表（仅 T2V）===========
    ENTRY_VEO_3_1_GENERATE_001,
    ENTRY_VEO_3_1_FAST_GENERATE_001,
    ENTRY_SORA_2_T2V,
    ENTRY_KLING_V3,
    ENTRY_WAN_2_6_T2V,
    ENTRY_WAN_2_7_T2V,
    ENTRY_WAN_3_0_T2V,
    ENTRY_HAILUO_H3_MAX_T2V,
    ENTRY_HAILUO_H3_T2V,
    ENTRY_HAILUO_2_3_T2V,
    # =========== Image-to-Video（Phase 5）===========
    ENTRY_VEO_3_1_I2V,
    ENTRY_KLING_V3_I2V,
    ENTRY_WAN_2_6_I2V,
    ENTRY_DOUBAO_SEEDANCE_1_5_PRO_I2V,
    ENTRY_DOUBAO_SEEDANCE_2_0_I2V,
    ENTRY_DOUBAO_SEEDANCE_2_0_R2V,
    ENTRY_VIDU_I2V,
    ENTRY_VIDU_START_END,
    ENTRY_SORA_2_I2V,
    ENTRY_HAILUO_H3_MAX_I2V,
    ENTRY_HAILUO_H3_I2V,
    ENTRY_HAILUO_H3_R2V,
    ENTRY_HAILUO_2_3_I2V,
    ENTRY_WAN_2_2_I2V,
    ENTRY_WAN_2_5_I2V,
    ENTRY_WAN_2_7_I2V,
    ENTRY_WAN_2_7_R2V,
    ENTRY_WAN_3_0_I2V,
    ENTRY_WAN_3_0_R2V,
    ENTRY_WAN_2_7_VIDEOEDIT,
    ENTRY_GEMINI_OMNI_FLASH_EDIT,
    ENTRY_KLING_V2_6_I2V,
    ENTRY_HAPPYHORSE_I2V,
    ENTRY_HAILUO_02_I2V,
    ENTRY_HAILUO_2_3_FAST,
    ENTRY_KLING_O1_I2V,
    # =========== Image: Gemini 系（Phase 5 接入；走 UCloudGeminiImageProvider）===========
    # 这两条 entry 不带 image_body_builder——_build_registry 看到 logical_id 以
    # "gemini-" 开头时路由到 UCloudGeminiImageProvider，那里有自己的 body shaping。
    # 注：UCloud 已下线 gemini-2.5-flash-image-preview，改用 3.1-flash-image-preview。
    # gemini-3-pro-image 真名是 gemini-3-pro-image-preview。
    ENTRY_GEMINI_3_PRO_IMAGE,
    ENTRY_GEMINI_3_1_FLASH_IMAGE_PREVIEW,
    # =========== Image edit / 参考图 系（image_input_slots > 0）===========
    # 模型一栏走 OpenAI-compat /v1/images/generations，body 含 image 字段
    ENTRY_DOUBAO_SEEDREAM_EDIT,
    ENTRY_DOUBAO_SEEDREAM_5_0_EDIT,
    ENTRY_GPT_IMAGE_2_EDIT,
    ENTRY_GPT_IMAGE_2_5_FLARE_EDIT,
    ENTRY_GPT_IMAGE_2_5_SUNBURST_EDIT,
    ENTRY_GPT_IMAGE_1_5_EDIT,
    ENTRY_QWEN_IMAGE_EDIT,
    # ⚠️ Qwen/Qwen-Image (no-edit) 文档：仅 prompt + size + seed
    # gpt-image-1 / 1.5 / 2 文档：n + size + quality + output_format + output_compression
    # 这些非 edit 系的参数在 _gpt_image_2_body 已正确处理；下面 fallback entry 用 generic builder。
    ENTRY_STEP1X_EDIT,
    # Gemini 系 edit 变体：复用 UCloudGeminiImageProvider；slots 走 inline_data parts
    ENTRY_GEMINI_3_1_FLASH_IMAGE_PREVIEW_EDIT,
    ENTRY_GEMINI_3_PRO_IMAGE_EDIT,
    # =========== Image: Flux 系（black-forest-labs，专属端点）===========
    # 走 UCloudFluxProvider；endpoint = /v1/{backend_model_id} 直接 POST，
    # body 形态由 _flux_kontext_*_body 提供。
    ENTRY_FLUX_KONTEXT_PRO,
    ENTRY_FLUX_KONTEXT_PRO_MULTI,
    # =========== Flux 2 / Flux Pro 1.1（专属端点）===========
    ENTRY_FLUX_2_PRO,
    ENTRY_FLUX_2_PRO_MULTI,
    ENTRY_FLUX_PRO_1_1,
    ENTRY_FLUX_PRO_1_1_EDIT,
    # =========== Flux.1 Dev（OpenAI-compat 单图编辑系）===========
    ENTRY_FLUX_1_DEV,
    ENTRY_FLUX_1_DEV_EDIT,
    # =========== Wan 2.7 Image（OpenAI-compat 多图）===========
    ENTRY_WAN_2_7_IMAGE,
    ENTRY_WAN_2_7_IMAGE_PRO,
    ENTRY_WAN_2_7_IMAGE_EDIT,
    ENTRY_WAN_2_7_IMAGE_PRO_EDIT,
    ENTRY_FLUX_KONTEXT_MAX,
    ENTRY_FLUX_KONTEXT_MAX_MULTI,
    # =========== Image: 通用 fallback（仅 OpenAI-兼容）===========
    ENTRY_GPT_IMAGE_1,
    ENTRY_DOUBAO_SEEDREAM_5_0,
    # 其他视频模型。
    ENTRY_WAN_2_5_T2V,
    ENTRY_HAPPYHORSE_T2V,
    ENTRY_VIDU_T2V,
    ENTRY_VIDU_LIP_SYNC,
    ENTRY_DOUBAO_SEEDANCE_1_5_PRO_T2V,
    ENTRY_DOUBAO_SEEDANCE_2_0_T2V,
    ENTRY_HAILUO_02,
    ENTRY_KLING_O1,
    ENTRY_KLING_O3,
    ENTRY_KLING_V2_6_T2V,
    # =========== TTS: 语音生成（kind=text_to_speech，2026-07-02 新增）===========
    ENTRY_QWEN3_TTS_FLASH,
    ENTRY_SPEECH_2_8_HD,
    ENTRY_SPEECH_2_8_TURBO,
    ENTRY_SPEECH_2_6_HD,
    ENTRY_SPEECH_2_6_TURBO,
    ENTRY_SPEECH_02_HD,
    ENTRY_SPEECH_02_TURBO,
    ENTRY_INDEX_TTS_2,
    # =========== Text: 文本生成（kind=text_generation，2026-09-28 新增，画布文本节点用）===========
    ENTRY_QWEN3_7_PLUS,
    ENTRY_GEMINI_3_8_FLASH,
]


MODELS.extend(
    [
        ENTRY_QWEN_IMAGE_3,
        ENTRY_QWEN_IMAGE_3_EDIT,
        ENTRY_QWEN_IMAGE_3_PRO,
        ENTRY_QWEN_IMAGE_3_PRO_EDIT,
    ]
)

# ---------- PromptPolicy（MODELS 全量显式映射，装配期校验数量）----------

_PROMPT_POLICY_VERIFIED_AT = "2026-08-20"


def _prompt_policy(
    limit_type: Literal["hard", "soft_truncate", "product_cap"],
    maximum: int,
    source: str,
    note: str = "",
    verified_at: str = _PROMPT_POLICY_VERIFIED_AT,
) -> PromptPolicy:
    return PromptPolicy(
        limit_type=limit_type,
        unit="unicode_codepoints",
        max=maximum,
        source=source,
        verified_at=verified_at,
        endpoint=("https://api.modelverse.cn" if "ucloud_live_audit" in source else None),
        note=note,
    )


_HARD_LIVE_32K = _prompt_policy("hard", 32_000, "ucloud_live_audit")
_HARD_LIVE_32K_GPT_IMAGE_2_5 = _prompt_policy(
    "hard",
    32_000,
    "ucloud_live_audit",
    "The upstream rejects prompts longer than 32,000 characters.",
    verified_at="2026-09-16",
)
_HARD_LIVE_10K = _prompt_policy("hard", 10_000, "ucloud_live_audit")
_H3_MAX_PRODUCT_CAP = _prompt_policy(
    "product_cap",
    7_000,
    "box_product_cap",
    "Platform product cap; upstream prompt boundary not live-verified.",
    verified_at="2026-10-19",
)
_HARD_LIVE_7K = _prompt_policy("hard", 7_000, "ucloud_live_audit")
_HARD_LIVE_5K = _prompt_policy("hard", 5_000, "ucloud_live_audit")
_HARD_LIVE_3K = _prompt_policy("hard", 3_000, "ucloud_live_audit")
_HARD_LIVE_2500 = _prompt_policy("hard", 2_500, "ucloud_live_audit")
_HARD_LIVE_2K = _prompt_policy("hard", 2_000, "ucloud_live_audit")
_HARD_VENDOR_512 = _prompt_policy(
    "hard",
    512,
    "vendor_contract",
    "UCloud route was offline at both 96 and 513 characters; not live-verified.",
)
_PRODUCT_CAP_4K = _prompt_policy(
    "product_cap",
    4_000,
    "box_product_cap",
    "UCloud accepted 4,001 characters; no exact hard maximum was established.",
)
_PRODUCT_CAP_2K = _prompt_policy(
    "product_cap",
    2_000,
    "box_product_cap",
    "Hidden legacy entry; preserves its existing product limit.",
)
_HIDDEN_PRODUCT_CAP_4K = _prompt_policy(
    "product_cap",
    4_000,
    "box_product_cap",
    "Hidden legacy entry; not included in the 2026-08-20 live audit.",
)
_PRODUCT_CAP_10K = _prompt_policy(
    "product_cap",
    10_000,
    "box_product_cap",
    "UCloud accepted at least 10,001 characters; box product policy retains 10,000.",
)
_PRODUCT_QWEN_IMAGE_4K = _prompt_policy(
    "product_cap",
    4_000,
    "box_product_cap",
    "Vendor effective input is 800 tokens, then silently truncates.",
)
_SOFT_WAN_1500 = _prompt_policy(
    "soft_truncate",
    1_500,
    "ucloud_live_audit+vendor_contract",
    "UCloud accepts longer requests, but the vendor silently truncates beyond 1,500 characters.",
)
_PRODUCT_GEMINI_65K_4K = _prompt_policy(
    "product_cap",
    4_000,
    "box_product_cap",
    "Vendor contract is a 65,536-token total input window, not a prompt character limit.",
)
_PRODUCT_GEMINI_131K_4K = _prompt_policy(
    "product_cap",
    4_000,
    "box_product_cap",
    "Vendor contract is a 131,072-token total input window, not a prompt character limit.",
)
_SOFT_WAN_5K = _prompt_policy(
    "soft_truncate",
    5_000,
    "ucloud_live_audit+vendor_contract",
    "Vendor silently truncates beyond 5,000 characters.",
)
_SOFT_HAPPYHORSE_2500 = _prompt_policy(
    "soft_truncate",
    2_500,
    "ucloud_live_audit+vendor_contract",
    "Language-safe cap: CJK truncates beyond 2,500; non-CJK can consume up to 5,000.",
)
_SOFT_WAN30_20K = _prompt_policy(
    "soft_truncate",
    20_000,
    "vendor_contract",
    "The vendor truncates prompts beyond 20,000 characters.",
)
_PRODUCT_CAP_30K_TEXT = _prompt_policy(
    "product_cap",
    30_000,
    "box_product_cap",
    "The 30,000-character cap is a product limit independent of the model context window.",
    verified_at="2026-09-28",
)


# Every key is intentional. Do not replace this with a fallback/get(default): import-time
# exact-set validation is what prevents a newly added model from inheriting an invented 4k cap.
_QWEN_3_PRODUCT_CAP = _prompt_policy(
    "product_cap",
    32_000,
    "box_product_cap+vendor_contract",
    "Transport cap; vendor recommendation is 4500 tokens, not characters.",
    verified_at="2026-10-14",
)

_PROMPT_POLICIES: dict[str, PromptPolicy] = {
    **{
        e.logical_id: _QWEN_3_PRODUCT_CAP
        for e in (
            ENTRY_QWEN_IMAGE_3,
            ENTRY_QWEN_IMAGE_3_EDIT,
            ENTRY_QWEN_IMAGE_3_PRO,
            ENTRY_QWEN_IMAGE_3_PRO_EDIT,
        )
    },
    "gpt-image-2": _HARD_LIVE_32K,
    "gpt-image-2.5-flare": _HARD_LIVE_32K_GPT_IMAGE_2_5,
    "gpt-image-2.5-sunburst": _HARD_LIVE_32K_GPT_IMAGE_2_5,
    "gpt-image-1.5": _HARD_LIVE_32K,
    "Qwen/Qwen-Image": _PRODUCT_QWEN_IMAGE_4K,
    "doubao-seedream": _PRODUCT_CAP_4K,
    "veo-3.1-generate-001": _PRODUCT_CAP_4K,
    "veo-3.1-fast-generate-001": _PRODUCT_CAP_4K,
    "openai/sora-2/text-to-video": _HIDDEN_PRODUCT_CAP_4K,
    "kling-v3": _HARD_LIVE_2500,
    "Wan-AI/Wan2.6-T2V": _SOFT_WAN_1500,
    "wan2.7-t2v": _SOFT_WAN_5K,
    "MiniMax-H3-Max": _H3_MAX_PRODUCT_CAP,
    "MiniMax-H3-Max-I2V": _H3_MAX_PRODUCT_CAP,
    "MiniMax-H3": _HARD_LIVE_7K,
    "MiniMax-Hailuo-2.3-T2V": _HARD_LIVE_2K,
    "veo-3.1-i2v": _PRODUCT_CAP_4K,
    "kling-v3-i2v": _HARD_LIVE_2500,
    "Wan-AI/Wan2.6-I2V": _SOFT_WAN_1500,
    "doubao-seedance-1-5-pro-i2v": _PRODUCT_CAP_4K,
    "doubao-seedance-2-0-i2v": _PRODUCT_CAP_4K,
    "doubao-seedance-2-0-r2v": _PRODUCT_CAP_4K,
    "Vidu/ImageToVideo": _HARD_LIVE_5K,
    "Vidu/StartEnd2Video": _HARD_LIVE_5K,
    "OpenAI/Sora2-I2V": _HIDDEN_PRODUCT_CAP_4K,
    "MiniMax-H3-I2V": _HARD_LIVE_7K,
    "MiniMax-H3-R2V": _HARD_LIVE_7K,
    "MiniMax-Hailuo-2.3-I2V": _HARD_LIVE_3K,
    "Wan-AI/Wan2.2-I2V": _HIDDEN_PRODUCT_CAP_4K,
    "Wan-AI/Wan2.5-I2V": _SOFT_WAN_1500,
    "wan2.7-i2v": _SOFT_WAN_5K,
    "wan2.7-r2v": _SOFT_WAN_5K,
    "wan3.0-t2v": _SOFT_WAN30_20K,
    "wan3.0-i2v": _SOFT_WAN30_20K,
    "wan3.0-r2v": _SOFT_WAN30_20K,
    "wan2.7-videoedit": _SOFT_WAN_5K,
    "gemini-omni-flash-edit": _PRODUCT_CAP_4K,
    "Kling-v2.6-I2V": _HARD_LIVE_2500,
    "HappyHorse-1.0/I2V": _SOFT_HAPPYHORSE_2500,
    "MiniMax-Hailuo-02-I2V": _HARD_LIVE_2K,
    "MiniMax-Hailuo-2.3-Fast": _HARD_LIVE_2K,
    "Kling-O1-I2V": _HARD_LIVE_2500,
    "gemini-3-pro-image": _PRODUCT_GEMINI_65K_4K,
    "gemini-3.1-flash-image-preview": _PRODUCT_GEMINI_131K_4K,
    "doubao-seedream-edit": _PRODUCT_CAP_4K,
    "doubao-seedream-5-0-edit": _PRODUCT_CAP_4K,
    "gpt-image-2-edit": _HARD_LIVE_32K,
    "gpt-image-2.5-flare-edit": _HARD_LIVE_32K_GPT_IMAGE_2_5,
    "gpt-image-2.5-sunburst-edit": _HARD_LIVE_32K_GPT_IMAGE_2_5,
    "gpt-image-1.5-edit": _HARD_LIVE_32K,
    "Qwen/Qwen-Image-Edit": _PRODUCT_QWEN_IMAGE_4K,
    "stepfun-ai/step1x-edit": _HARD_VENDOR_512,
    "gemini-3.1-flash-image-preview-edit": _PRODUCT_GEMINI_131K_4K,
    "gemini-3-pro-image-edit": _PRODUCT_GEMINI_65K_4K,
    "flux-kontext-pro": _HIDDEN_PRODUCT_CAP_4K,
    "flux-kontext-pro-multi": _HIDDEN_PRODUCT_CAP_4K,
    "flux-2-pro": _PRODUCT_CAP_4K,
    "flux-2-pro-multi": _PRODUCT_CAP_4K,
    "flux-pro-1.1": _PRODUCT_CAP_4K,
    "flux-pro-1.1-edit": _PRODUCT_CAP_4K,
    "black-forest-labs/flux.1-dev": _HIDDEN_PRODUCT_CAP_4K,
    "black-forest-labs/flux.1-dev-edit": _HIDDEN_PRODUCT_CAP_4K,
    "wan2.7-image": _SOFT_WAN_5K,
    "wan2.7-image-pro": _SOFT_WAN_5K,
    "wan2.7-image-edit": _SOFT_WAN_5K,
    "wan2.7-image-pro-edit": _SOFT_WAN_5K,
    "flux-kontext-max": _HIDDEN_PRODUCT_CAP_4K,
    "flux-kontext-max-multi": _HIDDEN_PRODUCT_CAP_4K,
    "gpt-image-1": _HARD_LIVE_32K,
    "doubao-seedream-5-0": _PRODUCT_CAP_4K,
    "Wan-AI/Wan2.5-T2V": _SOFT_WAN_1500,
    "HappyHorse-1.0/T2V": _SOFT_HAPPYHORSE_2500,
    "Vidu/Text2Video": _HARD_LIVE_5K,
    "Vidu/LipSync": _PRODUCT_CAP_2K,
    "doubao-seedance-1-5-pro-251215": _PRODUCT_CAP_4K,
    "doubao-seedance-2-0-260128": _PRODUCT_CAP_4K,
    "MiniMax-Hailuo-02": _HARD_LIVE_2K,
    "Kling-O1": _HARD_LIVE_2500,
    "Kling-O3": _HARD_LIVE_2500,
    "Kling-v2.6-T2V": _HARD_LIVE_2500,
    "qwen3-tts-flash": _PRODUCT_CAP_10K,
    "speech-2.8-hd": _HARD_LIVE_10K,
    "speech-2.8-turbo": _HARD_LIVE_10K,
    "speech-2.6-hd": _HARD_LIVE_10K,
    "speech-2.6-turbo": _HARD_LIVE_10K,
    "speech-02-hd": _HARD_LIVE_10K,
    "speech-02-turbo": _HARD_LIVE_10K,
    "IndexTeam/IndexTTS-2": _PRODUCT_CAP_10K,
    "qwen3.7-plus": _PRODUCT_CAP_30K_TEXT,
    "gemini-3.8-flash": _PRODUCT_CAP_30K_TEXT,
}

_NEGATIVE_PRODUCT_CAP_4K = _prompt_policy(
    "product_cap",
    4_000,
    "box_product_cap",
    "Independent negative-prompt product cap; UCloud accepted 4,001 characters.",
)
_NEGATIVE_SOFT_WAN_500 = _prompt_policy(
    "soft_truncate",
    500,
    "ucloud_live_audit+vendor_contract",
    "Vendor silently truncates negative_prompt beyond 500 characters.",
)
_NEGATIVE_HARD_KLING_2500 = _prompt_policy(
    "hard",
    2_500,
    "vendor_contract",
    "Independent negative-prompt contract; UCloud accepted the 2,501 probe.",
)

_NEGATIVE_PROMPT_POLICIES: dict[str, PromptPolicy] = {
    **{
        e.logical_id: _QWEN_3_PRODUCT_CAP
        for e in (
            ENTRY_QWEN_IMAGE_3,
            ENTRY_QWEN_IMAGE_3_EDIT,
            ENTRY_QWEN_IMAGE_3_PRO,
            ENTRY_QWEN_IMAGE_3_PRO_EDIT,
        )
    },
    "veo-3.1-generate-001": _NEGATIVE_PRODUCT_CAP_4K,
    "veo-3.1-fast-generate-001": _NEGATIVE_PRODUCT_CAP_4K,
    "veo-3.1-i2v": _NEGATIVE_PRODUCT_CAP_4K,
    "Wan-AI/Wan2.6-T2V": _NEGATIVE_PRODUCT_CAP_4K,
    "wan2.7-t2v": _NEGATIVE_SOFT_WAN_500,
    "wan2.7-r2v": _NEGATIVE_SOFT_WAN_500,
    "wan2.7-videoedit": _NEGATIVE_SOFT_WAN_500,
    "Kling-O3": _NEGATIVE_HARD_KLING_2500,
}


def _attach_prompt_policies(entries: list[ModelEntry]) -> list[ModelEntry]:
    entry_ids = {entry.logical_id for entry in entries}
    policy_ids = set(_PROMPT_POLICIES)
    if entry_ids != policy_ids:
        missing = sorted(entry_ids - policy_ids)
        extra = sorted(policy_ids - entry_ids)
        raise RuntimeError(f"PromptPolicy coverage drift: missing={missing}, extra={extra}")

    negative_entry_ids = {entry.logical_id for entry in entries if entry.supports_negative_prompt}
    negative_policy_ids = set(_NEGATIVE_PROMPT_POLICIES)
    if negative_entry_ids != negative_policy_ids:
        missing = sorted(negative_entry_ids - negative_policy_ids)
        extra = sorted(negative_policy_ids - negative_entry_ids)
        raise RuntimeError(
            f"negative PromptPolicy coverage drift: missing={missing}, extra={extra}"
        )

    attached: list[ModelEntry] = []
    for entry in entries:
        prompt_policy = _PROMPT_POLICIES[entry.logical_id]
        negative_policy = _NEGATIVE_PROMPT_POLICIES.get(entry.logical_id)
        attached.append(
            replace(
                entry,
                prompt_policy=prompt_policy,
                negative_prompt_policy=negative_policy,
                prompt_max_length=prompt_policy.max,
                negative_prompt_max_length=(
                    negative_policy.max
                    if negative_policy is not None
                    else entry.negative_prompt_max_length
                ),
            )
        )
    return attached


MODELS = _attach_prompt_policies(MODELS)


# ---------- 装配期一致性校验 ----------


def _validate_default_in_choices(entries: list[ModelEntry]) -> None:
    """assert default_params[k] ∈ supported_params[k] choices,跨 entry 防 drift。

    背景:62 个 entry 都手写 supported_params (chip choices) + default_params
    (chip 初值 + watermark/response_format 等 silent default),每加新字段 / 调
    default 要 3 处同步:supported_params / default_params / (seed 类) supports_seed
    布尔。当前实测 0 drift,但没有兜底——下次 audit 才发现就太晚 (上线后用户看
    到 chip 默认选不上,体感是"chip 显示与实际不符")。

    本函数在 module load 时执行,任一 entry 的 default 不在对应 choices 列表里
    立即 raise,worker / API server 启动就 fail-fast。silent-default (default 里
    有但 supported_params 没有此 key,如 watermark) 是合法形态,跳过。

    2026-05-24:决定不做 declarative ParamSpec 重构 (62 entry 大改,silent-default
    19/62 让 ParamSpec 实际更复杂);本函数是"防 drift 的最小代价替代"。
    """
    bad: list[str] = []
    for e in entries:
        for k, default_v in e.default_params.items():
            choices = e.supported_params.get(k)
            if choices is None:
                continue  # silent default (e.g. watermark) — 合法
            if not any(str(c) == str(default_v) for c in choices):
                bad.append(
                    f"{e.logical_id}.default_params[{k!r}]={default_v!r} "
                    f"not in supported_params[{k!r}]={choices!r}"
                )
    if bad:
        raise RuntimeError("Provider entry default-vs-choices drift:\n  " + "\n  ".join(bad))


_validate_default_in_choices(MODELS)


# ---------- 公共 API ----------

_HIDDEN_LOGICAL_IDS = {
    # 2026-10-19: 上游 MiniMax-Hailuo-2.3 已下线，文生/图生共用同一后端。
    # 保留历史 entry；供应商推荐替换 MiniMax-H3-Max，须独立验证后接入。
    "MiniMax-Hailuo-2.3-T2V",
    "MiniMax-Hailuo-2.3-I2V",
    # 保留已关闭的图像模型，以便解析历史作品。
    "Qwen/Qwen-Image",
    "Qwen/Qwen-Image-Edit",
    # 文生和图生共用同一上游模型。
    "MiniMax-Hailuo-02",
    "MiniMax-Hailuo-02-I2V",
    # 2026-05-28: LipSync 是“已有视频换口型”，不是当前要做的数字人口播入口。
    # 保留 entry 以兼容历史 generation / provider 单测，但不再对 UI / 新任务暴露。
    "Vidu/LipSync",
    # 已下线的 Flux 系列仅供解析历史作品。
    "flux-kontext-max",
    "flux-kontext-max-multi",
    "flux-kontext-pro",
    "flux-kontext-pro-multi",
    "black-forest-labs/flux.1-dev",
    "black-forest-labs/flux.1-dev-edit",
    # 2026-07-04: cn endpoint submit returns
    # `Invalid param: model [Wan-AI/Wan2.2-I2V] is offline`.
    # Keep the entry for historical generations/tests, but do not expose it for
    # new generation or admin model-policy configuration.
    "Wan-AI/Wan2.2-I2V",
    # Sora 2 的文生和图生模型都已下线。
    "openai/sora-2/text-to-video",
    "OpenAI/Sora2-I2V",
    # 2026-09-08: 按 UCloud 9/17 18:00 下线通知提前收起 Speech 02 两款。
    # 保留 entry 解析历史作品；新任务使用已接入的 speech-2.8-hd / speech-2.8-turbo。
    "speech-02-hd",
    "speech-02-turbo",
    # 首尾帧和文生视频共享已关闭的 Seedance 1.5 接入点。
    "doubao-seedance-1-5-pro-i2v",
    "doubao-seedance-1-5-pro-251215",
}


def list_enabled() -> list[ModelEntry]:
    """返回当前对用户可见 / 可新建的模型列表。"""
    return [m for m in MODELS if m.logical_id not in _HIDDEN_LOGICAL_IDS]


def get_by_logical_id(model_id: str) -> ModelEntry | None:
    return next((m for m in MODELS if m.logical_id == model_id), None)
