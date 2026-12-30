"""阿里万相 Wan 系（Wan 2.x 视频 + Wan 2.7 图像 + HappyHorse 共享 schema）。

- Wan 2.6 t2v：input.size + parameters.duration
- Wan 2.6 i2v：input.img_url（**单字段**，HappyHorse 共享此 schema）
- Wan 2.2 / 2.5 i2v：input.first_frame_url + last_frame_url（首尾帧）
- Wan 2.7 image：OpenAI-compat /v1/images/generations，body.images = array
- Wan 2.5 t2v / HappyHorse t2v：通用 fallback（_generic_video_submit）
"""

from __future__ import annotations

from typing import Any

from app.core.upload_limits import LEGACY_IMAGE_INPUT_MIME_TYPES, MAX_MEDIUM_IMAGE_INPUT_BYTES
from app.providers.base import GenerationRequest
from app.providers.exceptions import INVALID_REQUEST, ProviderError
from app.providers.ucloud._common import (
    REFERENCE_MEDIA_REQUIRED_MESSAGE,
    SEED_MAX_UINT32,
    ImageSlot,
    ModelEntry,
    VideoSlot,
    coerce_bool,
    prefer_public_asset_url,
)

WAN27_IMAGE_MIN_SIZE = 240
WAN27_IMAGE_MAX_SIZE = 8000
WAN27_IMAGE_MIN_ASPECT_RATIO = 1 / 8
WAN27_IMAGE_MAX_ASPECT_RATIO = 8


def _wan_26_t2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Wan 2.6 T2V：size 必传（像素，含 720P/1080P 档位） + duration + seed。

    可选字段（2026-05-27 doc audit 补齐）：
    - input.audio_url：音频驱动；超长截断、过短后半段静音。前端暂无音频文件
      上传 UI，CLI / reuse 现有作品可填 URL string。
    - input.negative_prompt：走 supports_negative_prompt 范式（前端 textarea）
    - parameters.prompt_extend：bool，default true，prompt 智能改写
    - parameters.shot_type：single/multi，default single，仅 prompt_extend=true 生效
    """
    p = req.params
    parameters: dict[str, Any] = {
        "size": p.get("size", "1280x720"),
        "duration": int(p.get("duration", 5)),
    }
    if "seed" in p:
        parameters["seed"] = int(p["seed"])
    if "prompt_extend" in p:
        parameters["prompt_extend"] = bool(p["prompt_extend"])
    if "shot_type" in p:
        parameters["shot_type"] = str(p["shot_type"])
    input_section: dict[str, Any] = {"prompt": req.prompt}
    if p.get("negative_prompt"):
        input_section["negative_prompt"] = str(p["negative_prompt"])
    if p.get("audio_url"):
        input_section["audio_url"] = str(p["audio_url"])
    return {
        "model": entry.backend_model_id,
        "input": input_section,
        "parameters": parameters,
    }


def _wan_26_i2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Wan 2.6 I2V：input.img_url（**单字段，不是 first_frame_url**）。

    HappyHorse i2v 共享本 builder；HappyHorse doc default `watermark: true`，
    通过 entry.default_params["watermark"] 显式落到 parameters（wan2.6 doc 无此字段，
    所以 wan2.6 entry 不声明 default_params.watermark，本 builder 跳过写入）。
    """
    p = req.params
    parameters: dict[str, Any] = {
        "resolution": p.get("resolution", "1080P"),
        "duration": int(p.get("duration", 5)),
    }
    if "watermark" in entry.default_params:
        parameters["watermark"] = bool(entry.default_params["watermark"])
    if "seed" in p:
        parameters["seed"] = int(p["seed"])
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "input": {"prompt": req.prompt},
        "parameters": parameters,
    }
    if entry.image_input_slots:
        slot = entry.image_input_slots[0]
        if req.input_assets:
            asset = req.input_assets[0]
            url = asset.data_url or asset.presigned_url
            if url:
                body["input"]["img_url"] = url
        if "img_url" not in body["input"] and slot.required:
            raise ValueError("wan2.6 i2v requires img_url (first frame)")
    return body


def _happyhorse_t2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """HappyHorse t2v：resolution + ratio + duration + watermark。

    上游 doc default `watermark: true`，必须显式写 false。
    """
    p = req.params
    parameters: dict[str, Any] = {
        "resolution": p.get("resolution", "1080P"),
        "ratio": p.get("ratio", "16:9"),
        "duration": int(p.get("duration", 5)),
    }
    if "watermark" in entry.default_params:
        parameters["watermark"] = bool(entry.default_params["watermark"])
    if "seed" in p:
        parameters["seed"] = int(p["seed"])
    return {
        "model": entry.backend_model_id,
        "input": {"prompt": req.prompt},
        "parameters": parameters,
    }


def _wan_22_25_i2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Wan 2.2 / 2.5 I2V：input.first_frame_url + input.last_frame_url（首尾帧）。

    与 Wan2.6 字段名不同。Wan2.5 还可选 audio_url（暂不暴露）。
    """
    p = req.params
    parameters: dict[str, Any] = {
        "resolution": p.get("resolution", "720p"),
        "duration": int(p.get("duration", 5)),
    }
    if "seed" in p:
        parameters["seed"] = int(p["seed"])
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "input": {"prompt": req.prompt},
        "parameters": parameters,
    }
    if entry.image_input_slots:
        if req.input_assets:
            asset0 = req.input_assets[0]
            url0 = asset0.data_url or asset0.presigned_url
            if url0:
                body["input"]["first_frame_url"] = url0
        if "first_frame_url" not in body["input"] and entry.image_input_slots[0].required:
            raise ValueError(f"{entry.logical_id} requires first_frame_url")
        if len(req.input_assets) >= 2:
            asset1 = req.input_assets[1]
            url1 = asset1.data_url or asset1.presigned_url
            if url1:
                body["input"]["last_frame_url"] = url1
    return body


def _wan27_image_body(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Wan2.7 Image：OpenAI-compat /v1/images/generations。

    支持 prompt + image (单) + images (多, 优先于 image)；size 1K/2K/4K 或像素；
    n 1-4，可开 enable_sequential 出组图。
    """
    p = req.params
    body: dict[str, Any] = {
        "model": entry.backend_model_id,
        "prompt": req.prompt,
    }
    if "size" in p:
        body["size"] = p["size"]
    if "n" in p:
        body["n"] = int(p["n"])
    if "seed" in p:
        body["seed"] = int(p["seed"])
    if "thinking_mode" in p:
        body["thinking_mode"] = bool(p["thinking_mode"])
    if "enable_sequential" in p:
        body["enable_sequential"] = bool(p["enable_sequential"])
    # 上游 doc default watermark=true 会出「AI 生成」水印;entry.default_params 落
    # false,provider pre-merge 进 params 后由这里透传(原来靠 builder 之后的
    # body.setdefault 兜底,merge 时机反转后 builder 必须自己写)。
    if "watermark" in p:
        body["watermark"] = bool(p["watermark"])

    if entry.image_input_slots:
        slot = entry.image_input_slots[0]
        images: list[str] = []
        for i in range(slot.max_count):
            if i < len(req.input_assets):
                asset = req.input_assets[i]
                url = asset.data_url or asset.presigned_url
                if url:
                    images.append(url)
        if not images:
            if slot.required:
                raise ValueError("wan2.7 edit requires images")
        else:
            body["images"] = images
    return body


# slot.key → input.media[].type 映射（mirror doubao._SEEDANCE_SLOT_ROLE）。
# 上游 doc：i2v type ∈ {first_frame, last_frame, first_clip, driving_audio}（后两者一期不做），
# r2v type ∈ {reference_image, reference_video, first_frame}（first_frame 槽一期不做）。
_WAN27_SLOT_TYPE: dict[str, str] = {
    "image": "first_frame",
    "image_tail": "last_frame",
    "reference_image": "reference_image",
}

# video slot key → media type（r2v 参考视频 vs videoedit 待编辑视频）。
_WAN27_VIDEO_SLOT_TYPE: dict[str, str] = {
    "reference_video": "reference_video",
    "video": "video",
}

# 参考图片与参考视频合计最多 5 项，超限会在提交后异步失败。
_WAN27_MAX_REFERENCE_MEDIA = 5


def _wan27_video_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """wan2.7-t2v / i2v / r2v 共享 submit builder：input.media[] type-tagged 协议。

    - t2v 纯文本：input 不发 media 键（上游 input schema additional properties
      not allowed，空数组同样多余）。
    - i2v：image/image_tail 槽 → first_frame/last_frame（key 沿用首尾帧惯例，
      前端零改动获得现成首尾帧 UI）。
    - r2v：reference_image 槽（≤5）+ params.video_list（Kling-O3 前端通道，
      worker 已通用 rewrite 成 US3 直链）→ reference_image / reference_video；
      图在前视频在后——prompt 引用编号按类型独立计数（Image N / Video 1），
      与前端 picker 顺序一致。
    - watermark 必须显式发送。
    - 提交接口不校验媒体是否为空，r2v 须在本地检查至少一项参考媒体。
    """
    p = req.params
    parameters: dict[str, Any] = {
        "resolution": str(p.get("resolution", "720P")),
        "watermark": coerce_bool(p.get("watermark", False)),
    }
    if "duration" in entry.supported_params:
        parameters["duration"] = int(p.get("duration", 5))
    elif "duration" in p:
        # 视频编辑必须显式传入时长，缺省或传 0 时上游仅生成 2 秒。
        parameters["duration"] = max(2, min(10, int(p["duration"])))
    if "ratio" in entry.supported_params and "ratio" in p:
        parameters["ratio"] = str(p["ratio"])
    if "prompt_extend" in entry.supported_params and "prompt_extend" in p:
        parameters["prompt_extend"] = coerce_bool(p["prompt_extend"])
    if "audio_setting" in entry.supported_params and "audio_setting" in p:
        # origin 保留原声，auto 可能重新配音。
        parameters["audio_setting"] = str(p["audio_setting"])
    if "seed" in p:
        parameters["seed"] = int(p["seed"])

    input_section: dict[str, Any] = {"prompt": req.prompt}
    if entry.supports_negative_prompt and p.get("negative_prompt"):
        input_section["negative_prompt"] = str(p["negative_prompt"])

    media: list[dict[str, str]] = []
    pos = 0
    for slot in entry.image_input_slots:
        media_type = _WAN27_SLOT_TYPE.get(slot.key, slot.key)
        cap = max(1, slot.max_count)
        slot_count = 0
        for j in range(cap):
            idx = pos + j
            if idx >= len(req.input_assets):
                break
            url = prefer_public_asset_url(req.input_assets[idx])
            if not url:
                continue
            media.append({"type": media_type, "url": url})
            slot_count += 1
        pos += cap
        if slot.required and slot_count == 0:
            raise ValueError(f"{entry.logical_id} requires image slot {slot.key}")

    video_count = 0
    if entry.video_input_slots:
        vslot = entry.video_input_slots[0]
        video_type = _WAN27_VIDEO_SLOT_TYPE.get(vslot.key, vslot.key)
        raw_videos = p.get("video_list")
        if isinstance(raw_videos, list):
            for item in raw_videos:
                if isinstance(item, dict) and item.get("video_url"):
                    media.append({"type": video_type, "url": str(item["video_url"])})
                    video_count += 1
        if vslot.required and video_count == 0:
            raise ProviderError(
                INVALID_REQUEST,
                "请选择一段要修改的视频",
                raw={"model_id": entry.logical_id},
            )

    # 主角色声音参考（仅声明了 reference_video slot 的 r2v 形态；videoedit 的 video
    # slot media item schema 无该字段，i2v 无 video slot 也不挂）。挂第一个参考项 =
    # 简化版「主角色」语义；LipSync 遗产通道 params.audio_url，worker rewrite 白名单
    # 已含该键（US3 直链零改动）。
    if (
        entry.video_input_slots
        and entry.video_input_slots[0].key == "reference_video"
        and media
        and p.get("audio_url")
    ):
        media[0]["reference_voice"] = str(p["audio_url"])

    has_media_slots = bool(entry.image_input_slots or entry.video_input_slots)
    if has_media_slots and not media:
        raise ProviderError(
            INVALID_REQUEST,
            REFERENCE_MEDIA_REQUIRED_MESSAGE,
            raw={"model_id": entry.logical_id},
        )
    ref_count = sum(1 for m in media if m["type"] in ("reference_image", "reference_video"))
    if ref_count > _WAN27_MAX_REFERENCE_MEDIA:
        raise ProviderError(
            INVALID_REQUEST,
            "参考图与参考视频合计最多 5 个，请删减后再试",
            raw={"model_id": entry.logical_id, "reference_count": ref_count},
        )
    if media:
        input_section["media"] = media

    return {
        "model": entry.backend_model_id,
        "input": input_section,
        "parameters": parameters,
    }


# Wan 3.0 支持至多 10 张参考图、5 段共 15 秒的参考视频。
# 首尾帧与参考媒体混用会异步失败，因此三种输入模式独立注册。
_WAN30_MAX_REFERENCE_IMAGES = 10
_WAN30_MAX_REFERENCE_VIDEOS = 5


def _wan30_video_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """wan3.0-t2v / i2v / r2v 共享 submit builder：input.media[] type-tagged 协议。

    刻意镜像 _wan27_video_submit 而非参数化共享（videoedit「镜像不抽象」先例）——
    与 wan2.7 的 4 处差异：
    - `audio` bool（非 wan2.7 的 audio_setting），gate 到 supported_params
    - 不发 negative_prompt（doc input 无该字段，entry supports_negative_prompt=False）
    - 参考上限 图 ≤10 / 视频 ≤5（wan2.7 合计 ≤5）
    - 不挂 reference_voice（wan3.0 media item schema 只有 type/url）
    """
    p = req.params
    parameters: dict[str, Any] = {
        "resolution": str(p.get("resolution", "720P")),
        "watermark": coerce_bool(p.get("watermark", False)),
    }
    if "duration" in entry.supported_params:
        parameters["duration"] = int(p.get("duration", 5))
    if "ratio" in entry.supported_params and "ratio" in p:
        parameters["ratio"] = str(p["ratio"])
    if "audio" in entry.supported_params and "audio" in p:
        parameters["audio"] = coerce_bool(p["audio"])
    if "prompt_extend" in entry.supported_params and "prompt_extend" in p:
        parameters["prompt_extend"] = coerce_bool(p["prompt_extend"])
    if "seed" in p:
        parameters["seed"] = int(p["seed"])

    input_section: dict[str, Any] = {"prompt": req.prompt}

    media: list[dict[str, str]] = []
    pos = 0
    for slot in entry.image_input_slots:
        media_type = _WAN27_SLOT_TYPE.get(slot.key, slot.key)
        cap = max(1, slot.max_count)
        slot_count = 0
        for j in range(cap):
            idx = pos + j
            if idx >= len(req.input_assets):
                break
            url = prefer_public_asset_url(req.input_assets[idx])
            if not url:
                continue
            media.append({"type": media_type, "url": url})
            slot_count += 1
        pos += cap
        if slot.required and slot_count == 0:
            raise ValueError(f"{entry.logical_id} requires image slot {slot.key}")

    video_count = 0
    if entry.video_input_slots:
        raw_videos = p.get("video_list")
        if isinstance(raw_videos, list):
            for item in raw_videos:
                if isinstance(item, dict) and item.get("video_url"):
                    media.append({"type": "reference_video", "url": str(item["video_url"])})
                    video_count += 1

    has_media_slots = bool(entry.image_input_slots or entry.video_input_slots)
    all_optional = has_media_slots and not any(s.required for s in entry.image_input_slots)
    if all_optional and not media:
        raise ProviderError(
            INVALID_REQUEST,
            REFERENCE_MEDIA_REQUIRED_MESSAGE,
            raw={"model_id": entry.logical_id},
        )
    ref_image_count = sum(1 for m in media if m["type"] == "reference_image")
    if ref_image_count > _WAN30_MAX_REFERENCE_IMAGES:
        raise ProviderError(
            INVALID_REQUEST,
            "参考图最多 10 张，请删减后再试",
            raw={"model_id": entry.logical_id, "reference_image_count": ref_image_count},
        )
    if video_count > _WAN30_MAX_REFERENCE_VIDEOS:
        raise ProviderError(
            INVALID_REQUEST,
            "参考视频最多 5 段，请删减后再试",
            raw={"model_id": entry.logical_id, "reference_video_count": video_count},
        )
    if media:
        input_section["media"] = media

    return {
        "model": entry.backend_model_id,
        "input": input_section,
        "parameters": parameters,
    }


# ---------- ModelEntry 行 ----------

ENTRY_WAN_2_6_T2V = ModelEntry(
    logical_id="Wan-AI/Wan2.6-T2V",
    backend_model_id="Wan-AI/Wan2.6-T2V",
    kind="text_to_video",
    display_name="万相 2.6 T2V（阿里）",
    description=(
        "阿里万相 2.6 文生视频。中文友好、速度快；720p / 1080p 横竖屏，可加音频驱动 + 多镜头切换。"
    ),
    supported_params={
        "size": ["1280x720", "720x1280", "1920x1080", "1080x1920"],
        "duration": [5, 10, 15],
        # doc default prompt_extend=true；smart prompt 改写
        "prompt_extend": [True, False],
        # doc default single；仅 prompt_extend=true 生效
        "shot_type": ["single", "multi"],
    },
    default_params={
        "size": "1280x720",
        "duration": 5,
        "prompt_extend": True,
        "shot_type": "single",
    },
    video_submit_builder=_wan_26_t2v_submit,
    supports_seed=True,
    supports_negative_prompt=True,
)

ENTRY_WAN_2_6_I2V = ModelEntry(
    logical_id="Wan-AI/Wan2.6-I2V",
    backend_model_id="Wan-AI/Wan2.6-I2V",
    kind="image_to_video",
    display_name="Wan 2.6 (Image to Video)",
    description="阿里万相 2.6 图生视频。一张图作为起手帧；720p / 1080p。",
    supported_params={
        "resolution": ["720P", "1080P"],
        "duration": [5, 10, 15],
    },
    # doc default resolution=1080P / duration=5
    default_params={"resolution": "1080P", "duration": 5},
    video_submit_builder=_wan_26_i2v_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="参考图",
            required=True,
            description="作为视频起手帧。",
        ),
    ),
    supports_seed=True,
    seed_max=SEED_MAX_UINT32,
)

ENTRY_WAN_2_2_I2V = ModelEntry(
    logical_id="Wan-AI/Wan2.2-I2V",
    backend_model_id="Wan-AI/Wan2.2-I2V",
    kind="image_to_video",
    display_name="万相 2.2 I2V（阿里）",
    description="阿里万相 2.2 图生视频，老版。可只用首帧，或加上尾帧做自然过渡。",
    supported_params={
        "resolution": ["480P", "720P"],
        "duration": [5, 8],
    },
    # doc 没明示 default；按高一档 720P + duration 5
    default_params={"resolution": "720P", "duration": 5},
    video_submit_builder=_wan_22_25_i2v_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="视频起手帧；必传。",
        ),
        ImageSlot(
            key="image_tail",
            label="尾帧",
            required=False,
            description="可选；给了，画面会从首帧自然过渡到尾帧。",
        ),
    ),
    supports_seed=True,
)

ENTRY_WAN_2_5_I2V = ModelEntry(
    logical_id="Wan-AI/Wan2.5-I2V",
    backend_model_id="Wan-AI/Wan2.5-I2V",
    kind="image_to_video",
    display_name="万相 2.5 I2V（阿里）",
    description="阿里万相 2.5 图生视频，质量增强版；一张图作为起手帧。",
    supported_params={
        "resolution": ["480p", "720p", "1080p"],
        "duration": [5, 10],
    },
    # builder fallback resolution=720p
    default_params={"resolution": "720p", "duration": 5},
    video_submit_builder=_wan_22_25_i2v_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="参考图",
            required=True,
            description="作为视频起手帧。",
        ),
    ),
    supports_seed=True,
)

ENTRY_WAN_2_7_T2V = ModelEntry(
    logical_id="wan2.7-t2v",
    backend_model_id="wan2.7-t2v",
    kind="text_to_video",
    display_name="万相 2.7（文生视频）",
    description="阿里万相 2.7 文生视频，新一代画质。2 - 15 秒灵活时长，中文友好；试稿建议 720P。",
    supported_params={
        "resolution": ["720P", "1080P"],
        "ratio": ["16:9", "9:16", "1:1", "4:3", "3:4"],
        # 上游实际可接受到 15 秒。
        "duration": list(range(2, 16)),
        "prompt_extend": [False, True],
        "watermark": [False, True],
    },
    # doc 未写 default；产品决策：720P 快省试稿优先 / 全系惯例 5s /
    # prompt_extend 开（短 prompt 智能扩写，同 Hailuo prompt_optimizer 思路）
    default_params={
        "resolution": "720P",
        "ratio": "16:9",
        "duration": 5,
        "prompt_extend": True,
        "watermark": False,
    },
    video_submit_builder=_wan27_video_submit,
    supports_negative_prompt=True,
    prompt_max_length=5000,
    negative_prompt_max_length=500,
    supports_seed=True,
)

ENTRY_WAN_2_7_I2V = ModelEntry(
    logical_id="wan2.7-i2v",
    backend_model_id="wan2.7-i2v",
    kind="image_to_video",
    display_name="万相 2.7（图生视频）",
    description="阿里万相 2.7 图生视频，新一代画质。首帧起手，可加尾帧做自然过渡；5 / 10 秒。",
    supported_params={
        "resolution": ["720P", "1080P"],
        "duration": [5, 10],
        "prompt_extend": [False, True],
        "watermark": [False, True],
    },
    default_params={
        "resolution": "720P",
        "duration": 5,
        "prompt_extend": True,
        "watermark": False,
    },
    video_submit_builder=_wan27_video_submit,
    # 上游拒独立尾帧: "last_frame must be accompanied by first_frame or first_clip"
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="视频开头那一帧；必传。",
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            allowed_mime_types=LEGACY_IMAGE_INPUT_MIME_TYPES,
            min_width=WAN27_IMAGE_MIN_SIZE,
            min_height=WAN27_IMAGE_MIN_SIZE,
            max_width=WAN27_IMAGE_MAX_SIZE,
            max_height=WAN27_IMAGE_MAX_SIZE,
            min_aspect_ratio=WAN27_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=WAN27_IMAGE_MAX_ASPECT_RATIO,
        ),
        ImageSlot(
            key="image_tail",
            label="尾帧",
            required=False,
            description="可选；给了，画面会从首帧自然过渡到尾帧。",
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            allowed_mime_types=LEGACY_IMAGE_INPUT_MIME_TYPES,
            min_width=WAN27_IMAGE_MIN_SIZE,
            min_height=WAN27_IMAGE_MIN_SIZE,
            max_width=WAN27_IMAGE_MAX_SIZE,
            max_height=WAN27_IMAGE_MAX_SIZE,
            min_aspect_ratio=WAN27_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=WAN27_IMAGE_MAX_ASPECT_RATIO,
        ),
    ),
    # doc：i2v seed max 4294967295（2^32-1，与 t2v/r2v 的 2^31-1 不同）。
    supports_seed=True,
    seed_max=SEED_MAX_UINT32,
)

ENTRY_WAN_2_7_R2V = ModelEntry(
    logical_id="wan2.7-r2v",
    requires_reference_media=True,
    backend_model_id="wan2.7-r2v",
    kind="image_to_video",
    display_name="万相 2.7（参考生视频）",
    description=(
        "阿里万相 2.7 多参考生视频。最多 5 个参考（图 + 视频合计），"
        "角色外观与声音保持一致；描述里可用 Image 1、Video 1 指代参考素材。"
    ),
    supported_params={
        "resolution": ["720P", "1080P"],
        "ratio": ["16:9", "9:16", "1:1", "4:3", "3:4"],
        # doc：含视频参考 2-10 / 纯图 2-15。entry 静态字典表达不了条件上限，
        # 取保守交集 2..10 保证任意组合不撞上游 400（vidu fast 先例）；
        # 纯图 11-15 档损失记 follow-up
        "duration": list(range(2, 11)),
        "prompt_extend": [False, True],
        "watermark": [False, True],
    },
    default_params={
        "resolution": "720P",
        "ratio": "16:9",
        "duration": 5,
        "prompt_extend": True,
        "watermark": False,
    },
    video_submit_builder=_wan27_video_submit,
    image_input_slots=(
        ImageSlot(
            key="reference_image",
            label="参考图",
            required=False,
            description="最多 5 个参考（图 + 视频合计）；角色、场景或风格指引。",
            max_count=5,
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            allowed_mime_types=LEGACY_IMAGE_INPUT_MIME_TYPES,
            min_width=WAN27_IMAGE_MIN_SIZE,
            min_height=WAN27_IMAGE_MIN_SIZE,
            max_width=WAN27_IMAGE_MAX_SIZE,
            max_height=WAN27_IMAGE_MAX_SIZE,
            min_aspect_ratio=WAN27_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=WAN27_IMAGE_MAX_ASPECT_RATIO,
        ),
    ),
    video_input_slots=(
        VideoSlot(
            key="reference_video",
            label="参考视频",
            required=False,
            description="可选；1 - 30 秒 MP4 / MOV，角色动作与声音参考。",
        ),
    ),
    supports_negative_prompt=True,
    prompt_max_length=5000,
    negative_prompt_max_length=500,
    supports_seed=True,
)

ENTRY_WAN_2_7_VIDEOEDIT = ModelEntry(
    logical_id="wan2.7-videoedit",
    backend_model_id="wan2.7-videoedit",
    kind="image_to_video",
    display_name="万相 2.7 视频编辑",
    description=(
        "阿里万相 2.7 视频编辑。一段原视频 + 一句改法 + 可选参考图 → 新视频；"
        "全局风格迁移、用参考图替换元素（如换装），可保留原声。"
    ),
    # 编辑时长由前端根据视频元数据设置，不展示独立选项。省略 ratio 以保留原片画幅。
    supported_params={
        "resolution": ["720P", "1080P"],
        "audio_setting": ["origin", "auto"],
        "watermark": [False, True],
    },
    default_params={
        "resolution": "720P",
        # 默认保留原声。
        "audio_setting": "origin",
        "watermark": False,
    },
    video_submit_builder=_wan27_video_submit,
    image_input_slots=(
        ImageSlot(
            key="reference_image",
            label="参考图",
            required=False,
            description="想替换进视频的元素（如换装参考），可不传。",
            max_count=4,
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            allowed_mime_types=LEGACY_IMAGE_INPUT_MIME_TYPES,
            min_width=WAN27_IMAGE_MIN_SIZE,
            min_height=WAN27_IMAGE_MIN_SIZE,
            max_width=WAN27_IMAGE_MAX_SIZE,
            max_height=WAN27_IMAGE_MAX_SIZE,
            min_aspect_ratio=WAN27_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=WAN27_IMAGE_MAX_ASPECT_RATIO,
        ),
    ),
    video_input_slots=(
        VideoSlot(
            key="video",
            label="待编辑视频",
            required=True,
            description="选一段要修改的视频（2-10 秒，MP4 / MOV）。",
        ),
    ),
    supports_negative_prompt=True,
    prompt_max_length=5000,
    negative_prompt_max_length=500,
    supports_seed=True,
)

# Wan 3.0 将统一模型按输入模式拆分为三个逻辑模型。默认开启音轨，分辨率为 720P。

# 上游只接受 2–15 和 17–30 秒，16 秒会返回 HTTP 400。
_WAN30_DURATION_FULL = [*range(2, 16), *range(17, 31)]
# r2v 保守 cap 15：有视频输入时 输入+输出 ≤30s、参考视频总 ≤15s → 输出 ≤15
# 保证任意组合不撞上游（vidu fast / wan2.7-r2v 保守交集先例）；纯图 16-30 档损失记 follow-up
_WAN30_DURATION_R2V = list(range(2, 16))

ENTRY_WAN_3_0_T2V = ModelEntry(
    logical_id="wan3.0-t2v",
    backend_model_id="wan3.0-video",
    kind="text_to_video",
    display_name="万相 3.0（文生视频）",
    description=(
        "阿里万相 3.0 文生视频，2 - 30 秒长镜头，主打全程角色与场景一致；可开有声输出（同价）。"
    ),
    supported_params={
        "resolution": ["480P", "720P", "1080P"],
        "ratio": ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4"],
        "duration": _WAN30_DURATION_FULL,
        "audio": [False, True],
        "prompt_extend": [False, True],
        "watermark": [False, True],
    },
    default_params={
        "resolution": "720P",
        "ratio": "16:9",
        "duration": 5,
        "audio": True,
        "prompt_extend": True,
        "watermark": False,
    },
    video_submit_builder=_wan30_video_submit,
    supports_negative_prompt=False,
    prompt_max_length=20000,
    supports_seed=True,
)

ENTRY_WAN_3_0_I2V = ModelEntry(
    logical_id="wan3.0-i2v",
    backend_model_id="wan3.0-video",
    kind="image_to_video",
    display_name="万相 3.0（图生视频）",
    description="阿里万相 3.0 图生视频，首帧起手可加尾帧过渡；2 - 30 秒，可开有声输出（同价）。",
    supported_params={
        "resolution": ["480P", "720P", "1080P"],
        "ratio": ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4"],
        "duration": _WAN30_DURATION_FULL,
        "audio": [False, True],
        "prompt_extend": [False, True],
        "watermark": [False, True],
    },
    default_params={
        "resolution": "720P",
        "ratio": "adaptive",
        "duration": 5,
        "audio": True,
        "prompt_extend": True,
        "watermark": False,
    },
    video_submit_builder=_wan30_video_submit,
    supports_negative_prompt=False,
    prompt_max_length=20000,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="视频开头那一帧；必传。",
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            allowed_mime_types=LEGACY_IMAGE_INPUT_MIME_TYPES,
            min_width=WAN27_IMAGE_MIN_SIZE,
            min_height=WAN27_IMAGE_MIN_SIZE,
            max_width=WAN27_IMAGE_MAX_SIZE,
            max_height=WAN27_IMAGE_MAX_SIZE,
            min_aspect_ratio=WAN27_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=WAN27_IMAGE_MAX_ASPECT_RATIO,
        ),
        ImageSlot(
            key="image_tail",
            label="尾帧",
            required=False,
            description="可选；给了，画面会从首帧自然过渡到尾帧。",
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            allowed_mime_types=LEGACY_IMAGE_INPUT_MIME_TYPES,
            min_width=WAN27_IMAGE_MIN_SIZE,
            min_height=WAN27_IMAGE_MIN_SIZE,
            max_width=WAN27_IMAGE_MAX_SIZE,
            max_height=WAN27_IMAGE_MAX_SIZE,
            min_aspect_ratio=WAN27_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=WAN27_IMAGE_MAX_ASPECT_RATIO,
        ),
    ),
    supports_seed=True,
)

ENTRY_WAN_3_0_R2V = ModelEntry(
    logical_id="wan3.0-r2v",
    requires_reference_media=True,
    backend_model_id="wan3.0-video",
    kind="image_to_video",
    display_name="万相 3.0（参考生视频）",
    description=(
        "阿里万相 3.0 全能参考生视频。参考图最多 10 张、可加 1 段参考视频，"
        "描述里可用「图1」「视频1」指代参考素材；可开有声输出（同价）。"
    ),
    supported_params={
        "resolution": ["480P", "720P", "1080P"],
        "ratio": ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4"],
        "duration": _WAN30_DURATION_R2V,
        "audio": [False, True],
        "prompt_extend": [False, True],
        "watermark": [False, True],
    },
    default_params={
        "resolution": "720P",
        "ratio": "16:9",
        "duration": 5,
        "audio": True,
        "prompt_extend": True,
        "watermark": False,
    },
    video_submit_builder=_wan30_video_submit,
    supports_negative_prompt=False,
    prompt_max_length=20000,
    image_input_slots=(
        ImageSlot(
            key="reference_image",
            label="参考图",
            required=False,
            description="最多 10 张；角色、场景或风格指引，描述里用「图1」指代。",
            max_count=10,
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            allowed_mime_types=LEGACY_IMAGE_INPUT_MIME_TYPES,
            min_width=WAN27_IMAGE_MIN_SIZE,
            min_height=WAN27_IMAGE_MIN_SIZE,
            max_width=WAN27_IMAGE_MAX_SIZE,
            max_height=WAN27_IMAGE_MAX_SIZE,
            min_aspect_ratio=WAN27_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=WAN27_IMAGE_MAX_ASPECT_RATIO,
        ),
    ),
    video_input_slots=(
        VideoSlot(
            key="reference_video",
            label="参考视频",
            required=False,
            # 上游 doc 称支持 ≤5 段（总 ≤15s，未实测），平台一期只接 1 段通道
            # （前端单视频选择器），文案说真话别替上游背书。
            description="可选；1 段 1 - 15 秒的 MP4 / MOV，动作与节奏参考。",
        ),
    ),
    supports_seed=True,
)

ENTRY_HAPPYHORSE_I2V = ModelEntry(
    logical_id="HappyHorse-1.0/I2V",
    backend_model_id="happyhorse-1.0-i2v",
    kind="image_to_video",
    display_name="Happy Horse 1.0 I2V",
    description="开源 Happy Horse 图生视频。720p / 1080p、3 - 15 秒灵活；性价比方案。",
    supported_params={
        "resolution": ["720P", "1080P"],
        # doc: duration 3-15 整数全集（之前只 [5,10,15] 是错的）
        "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    },
    # doc default resolution=1080P / duration=5 / watermark=false（内部不要水印）
    default_params={"resolution": "1080P", "duration": 5, "watermark": False},
    # _wan_26_i2v_submit 也走 input.img_url 单字段，兼容 HappyHorse i2v schema
    video_submit_builder=_wan_26_i2v_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="作为视频起手帧。",
        ),
    ),
    supports_seed=True,
)

ENTRY_WAN_2_7_IMAGE = ModelEntry(
    logical_id="wan2.7-image",
    backend_model_id="wan2.7-image",
    kind="text_to_image",
    display_name="万相 2.7（文生图）",
    description="阿里万相 2.7 文生图。开启「组图模式」可一次出多张连贯组图；中文友好。",
    # doc 列出 size 1K/2K/4K，但 2026-05-20 用户实测 t2i 上游拒 4K
    # ("Size 4K is not supported for t2i scenario. Maximum supported size is 2K")
    # → 以上游为准只暴露 ≤2K，避免假按钮
    supported_params={
        "size": ["1K", "2K", "1024x1024", "2048x2048"],
        "n": [1, 2, 3, 4],
        # doc 列出的可选 bool 字段；builder 已接，这里 supported_params 暴露成 chip
        "enable_sequential": [False, True],
        "thinking_mode": [False, True],
    },
    default_params={"watermark": False},
    image_body_builder=_wan27_image_body,
    supports_seed=True,
)

ENTRY_WAN_2_7_IMAGE_PRO = ModelEntry(
    logical_id="wan2.7-image-pro",
    backend_model_id="wan2.7-image-pro",
    kind="text_to_image",
    display_name="万相 2.7 Pro（文生图）",
    description="阿里万相 2.7 Pro 文生图，质量增强版。比标准版画面更精细。",
    # 同 wan2.7-image：t2i 上游最大 2K（2026-05-20 实测）
    supported_params={
        "size": ["1K", "2K", "1024x1024", "2048x2048"],
        "n": [1, 2, 3, 4],
        "enable_sequential": [False, True],
        "thinking_mode": [False, True],
    },
    default_params={"watermark": False},
    image_body_builder=_wan27_image_body,
    supports_seed=True,
)

ENTRY_WAN_2_7_IMAGE_EDIT = ModelEntry(
    logical_id="wan2.7-image-edit",
    backend_model_id="wan2.7-image",
    kind="text_to_image",
    display_name="万相 2.7（带参考图）",
    description="阿里万相 2.7 带参考图。1 - 4 张参考图，单图编辑或多图融合；中文友好。",
    # 同走 /v1/images/generations endpoint；文档未明示 edit 是否破例 4K，
    # 保守同步去掉避免假按钮
    supported_params={
        "size": ["1K", "2K", "1024x1024"],
        "n": [1, 2, 3, 4],
        "enable_sequential": [False, True],
        "thinking_mode": [False, True],
    },
    default_params={"watermark": False},
    image_body_builder=_wan27_image_body,
    image_input_slots=(
        ImageSlot(
            key="images",
            label="参考图",
            required=True,
            description="用于单图编辑或多图融合；首张必传。",
            max_count=4,
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            allowed_mime_types=LEGACY_IMAGE_INPUT_MIME_TYPES,
            min_width=WAN27_IMAGE_MIN_SIZE,
            min_height=WAN27_IMAGE_MIN_SIZE,
            max_width=WAN27_IMAGE_MAX_SIZE,
            max_height=WAN27_IMAGE_MAX_SIZE,
            min_aspect_ratio=WAN27_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=WAN27_IMAGE_MAX_ASPECT_RATIO,
        ),
    ),
    supports_seed=True,
)

ENTRY_WAN_2_7_IMAGE_PRO_EDIT = ModelEntry(
    logical_id="wan2.7-image-pro-edit",
    backend_model_id="wan2.7-image-pro",
    kind="text_to_image",
    display_name="万相 2.7 Pro（带参考图）",
    description="阿里万相 2.7 Pro 带参考图，质量增强版。1 - 4 张参考图融合；比标准版画面更精细。",
    # 同 wan2.7-image-edit：保守同步去 4K
    supported_params={
        "size": ["1K", "2K", "1024x1024"],
        "n": [1, 2, 3, 4],
        "enable_sequential": [False, True],
        "thinking_mode": [False, True],
    },
    default_params={"watermark": False},
    image_body_builder=_wan27_image_body,
    image_input_slots=(
        ImageSlot(
            key="images",
            label="参考图",
            required=True,
            description="用于单图编辑或多图融合；首张必传。",
            max_count=4,
            max_bytes=MAX_MEDIUM_IMAGE_INPUT_BYTES,
            allowed_mime_types=LEGACY_IMAGE_INPUT_MIME_TYPES,
            min_width=WAN27_IMAGE_MIN_SIZE,
            min_height=WAN27_IMAGE_MIN_SIZE,
            max_width=WAN27_IMAGE_MAX_SIZE,
            max_height=WAN27_IMAGE_MAX_SIZE,
            min_aspect_ratio=WAN27_IMAGE_MIN_ASPECT_RATIO,
            max_aspect_ratio=WAN27_IMAGE_MAX_ASPECT_RATIO,
        ),
    ),
    supports_seed=True,
)

ENTRY_WAN_2_5_T2V = ModelEntry(
    logical_id="Wan-AI/Wan2.5-T2V",
    backend_model_id="Wan-AI/Wan2.5-T2V",
    kind="text_to_video",
    display_name="万相 2.5 T2V",
    description="阿里万相 2.5 文生视频。480p / 720p / 1080p 三档，横竖屏可选；比 2.6 老一代。",
    supported_params={
        "size": ["832x480", "480x832", "1280x720", "720x1280", "1920x1080", "1080x1920"],
        "duration": [5, 10],
    },
    default_params={"size": "1280x720", "duration": 5},
    supports_seed=True,
)

ENTRY_HAPPYHORSE_T2V = ModelEntry(
    logical_id="HappyHorse-1.0/T2V",
    backend_model_id="happyhorse-1.0-t2v",
    kind="text_to_video",
    display_name="Happy Horse 1.0 T2V",
    description=(
        "开源 Happy Horse 文生视频。720p / 1080p × 横 / 竖 / 方屏，3 - 15 秒灵活；性价比方案。"
    ),
    supported_params={
        "resolution": ["720P", "1080P"],
        "ratio": ["16:9", "9:16", "1:1"],
        # doc: duration 3-15 整数全集（之前只 [5,10,15] 是错的）
        "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    },
    # doc default resolution=1080P / ratio=16:9 / duration=5 / watermark=false
    default_params={
        "resolution": "1080P",
        "ratio": "16:9",
        "duration": 5,
        "watermark": False,
    },
    video_submit_builder=_happyhorse_t2v_submit,
    supports_seed=True,
)
