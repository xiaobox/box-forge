"""快手 Kling 系（v3 / v2.6 / O1 / Omni 视频）。

- kling-v3 t2v：parameters.kling_v3_type=t2v，sound on/off
- kling-v3 / v2.6 i2v：parameters.image / image_tail（不在 input）
- kling-video-o1 i2v：parameters.image_list[] 数组协议（与 omni 同形态）
- kling-v3-omni：input.negative_prompt + parameters.image_list / video_list
  3 个图槽 (首/尾/通用参考) → image_list[i].type 映射;video_list 含 refer_type
    / keep_original_sound 透传。
"""

from __future__ import annotations

import base64
from typing import Any
from urllib.parse import urlparse

from app.core.input_assets import RuleViolation, format_seconds
from app.core.upload_limits import MAX_STRICT_IMAGE_INPUT_BYTES, STRICT_JPEG_PNG_IMAGE_MIME_TYPES
from app.providers.base import GenerationRequest, InputAsset
from app.providers.exceptions import INVALID_REQUEST, ProviderError
from app.providers.ucloud._common import LOCAL_URL_HOSTS, ImageSlot, ModelEntry, VideoSlot

# Kling-O3 ImageSlot.key → image_list[i].type 映射。None = 不带 type(通用参考)。
# doc §3.1 字面值: first_frame / end_frame (实测正确,见 spec §3.7 #2)。
_KLING_O3_SLOT_TYPE: dict[str, str | None] = {
    "image": "first_frame",
    "image_tail": "end_frame",
    "reference_image": None,
}
KLING_O3_IMAGE_INPUT_MAX_BYTES = MAX_STRICT_IMAGE_INPUT_BYTES
KLING_O3_MULTI_PROMPT_MAX_LENGTH = 512
KLING_O3_MULTI_SHOT_PLACEHOLDER = "（多镜头模式生成；prompt 见 params.multi_prompt）"

# ---- Kling-O3 参考视频（video_list）输入规则：service create 快拒 / worker 探针兜底 /
# builder last-mile 三处共用同一真源，规则只判断「已取得的值」。
KLING_O3_REFERENCE_VIDEO_MIN_SECONDS = 3.0
KLING_O3_REFERENCE_VIDEO_MAX_SECONDS = 10.0
KLING_O3_REFERENCE_VIDEO_MIN_FPS = 24.0
KLING_O3_REFERENCE_VIDEO_MAX_FPS = 60.0
KLING_O3_REFERENCE_VIDEO_MIN_DIMENSION = 720
KLING_O3_REFERENCE_VIDEO_MAX_DIMENSION = 2160
KLING_O3_REFERENCE_VIDEO_TAIL_FRAME_ERROR = (
    "Kling-O3 reference video does not support tail frame; remove the tail image before submitting"
)


def is_kling_o3_feature_reference_video(params: dict[str, Any]) -> bool:
    """video_list 第一项是否为 feature 参考（缺省即 feature）；base 模式返回 False。"""
    raw = params.get("video_list")
    if not isinstance(raw, list) or not raw:
        return False
    first = raw[0]
    if not isinstance(first, dict):
        return True
    return str(first.get("refer_type") or "feature") != "base"


def check_kling_o3_reference_video_duration(duration: float) -> RuleViolation | None:
    if KLING_O3_REFERENCE_VIDEO_MIN_SECONDS <= duration <= KLING_O3_REFERENCE_VIDEO_MAX_SECONDS:
        return None
    return RuleViolation(
        message=(
            f"Kling-O3 reference video must be 3-10 seconds; current={format_seconds(duration)}s"
        ),
        details={
            "duration_seconds": duration,
            "min_duration_seconds": KLING_O3_REFERENCE_VIDEO_MIN_SECONDS,
            "max_duration_seconds": KLING_O3_REFERENCE_VIDEO_MAX_SECONDS,
        },
    )


def check_kling_o3_reference_video_fps(frame_rate: float) -> RuleViolation | None:
    if KLING_O3_REFERENCE_VIDEO_MIN_FPS <= frame_rate <= KLING_O3_REFERENCE_VIDEO_MAX_FPS:
        return None
    return RuleViolation(
        message=f"Kling-O3 reference video must be 24-60 fps; current={frame_rate:.1f}fps",
        details={
            "video_fps": frame_rate,
            "min_video_fps": KLING_O3_REFERENCE_VIDEO_MIN_FPS,
            "max_video_fps": KLING_O3_REFERENCE_VIDEO_MAX_FPS,
        },
    )


def check_kling_o3_reference_video_dimensions(width: int, height: int) -> RuleViolation | None:
    if all(
        KLING_O3_REFERENCE_VIDEO_MIN_DIMENSION
        <= dimension
        <= KLING_O3_REFERENCE_VIDEO_MAX_DIMENSION
        for dimension in (width, height)
    ):
        return None
    return RuleViolation(
        message=(
            "Kling-O3 reference video dimensions must be 720-2160px per side; "
            f"current={width}x{height}px"
        ),
        details={
            "video_width": width,
            "video_height": height,
            "min_video_dimension": KLING_O3_REFERENCE_VIDEO_MIN_DIMENSION,
            "max_video_dimension": KLING_O3_REFERENCE_VIDEO_MAX_DIMENSION,
        },
    )


def _kling_image_url(asset: InputAsset) -> str | None:
    """Kling image_list 接受 URL 或裸 base64 (无 `data:image/...;base64,` 前缀)。

    生产 presigned_url 公网可达,优先用 URL (避免大 base64 JSON 触发 CDN 502 边缘错误,
    同 Seedance);dev MinIO (localhost:9000) 上游访问不到,降级 raw_bytes base64。
    若 raw_bytes 缺失但 data_url 存在 (含 'data:...;base64,' 前缀),strip 掉前缀。
    """
    presigned = asset.presigned_url or ""
    if presigned:
        host = urlparse(presigned).hostname or ""
        if host not in LOCAL_URL_HOSTS:
            return presigned
    if asset.raw_bytes:
        return base64.b64encode(asset.raw_bytes).decode("ascii")
    if asset.data_url:
        return asset.data_url.split(",", 1)[1] if "," in asset.data_url else asset.data_url
    return None


def _kling_v3_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Kling v3：mode (std/pro) + aspect_ratio + duration + sound。

    显式 kling_v3_type=t2v 强制走文生视频。
    """
    p = req.params
    return {
        "model": entry.backend_model_id,
        "input": {"prompt": req.prompt},
        "parameters": {
            "kling_v3_type": "t2v",
            "mode": p.get("mode", "std"),
            "aspect_ratio": p.get("aspect_ratio", "16:9"),
            "duration": int(p.get("duration", 5)),
            "sound": p.get("sound", "off"),
        },
    }


def _kling_i2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Kling v3 / v2.6 i2v：parameters.image / parameters.image_tail（不在 input）。

    doc：image 接受 URL 或纯 base64（**不带 data: 前缀**）。kling-v3 还需要
    parameters.kling_v3_type=i2v；v2.6 不需要。
    """
    p = req.params
    is_v3 = entry.backend_model_id == "kling-v3"
    parameters: dict[str, Any] = {
        "mode": p.get("mode", "pro" if not is_v3 else "std"),
        "aspect_ratio": p.get("aspect_ratio", "16:9"),
        "duration": int(p.get("duration", 5)),
    }
    if is_v3:
        parameters["kling_v3_type"] = "i2v"
        parameters["sound"] = p.get("sound", "off")

    if entry.image_input_slots:
        slot_required = entry.image_input_slots[0].required
        if req.input_assets:
            asset0 = req.input_assets[0]
            if image := _kling_image_url(asset0):
                parameters["image"] = image
        if "image" not in parameters and slot_required:
            raise ValueError(f"{entry.logical_id} requires first frame image")
        if len(req.input_assets) >= 2:
            asset1 = req.input_assets[1]
            if image_tail := _kling_image_url(asset1):
                parameters["image_tail"] = image_tail

    return {
        "model": entry.backend_model_id,
        "input": {"prompt": req.prompt},
        "parameters": parameters,
    }


def _kling_o1_i2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """kling-video-o1 i2v：parameters.image_list[] = [{image_url, type: first_frame|end_frame}]。

    与 kling-v3 / v2.6 i2v 用 parameters.image 单字段不同，O1 走 image_list 数组协议
    （和 kling-v3-omni 同种格式）。
    """
    p = req.params
    parameters: dict[str, Any] = {
        "mode": p.get("mode", "pro"),
        "aspect_ratio": p.get("aspect_ratio", "16:9"),
        "duration": int(p.get("duration", 5)),
    }
    image_list: list[dict[str, str]] = []
    if entry.image_input_slots and req.input_assets:
        asset0 = req.input_assets[0]
        url0 = _kling_image_url(asset0)
        if url0:
            image_list.append({"image_url": url0, "type": "first_frame"})
        if url0 and len(req.input_assets) >= 2:
            asset1 = req.input_assets[1]
            url1 = _kling_image_url(asset1)
            if url1:
                image_list.append({"image_url": url1, "type": "end_frame"})
    if entry.image_input_slots and entry.image_input_slots[0].required and not image_list:
        raise ValueError(f"{entry.logical_id} requires first frame image")
    if image_list:
        parameters["image_list"] = image_list
    return {
        "model": entry.backend_model_id,
        "input": {"prompt": req.prompt},
        "parameters": parameters,
    }


def _build_kling_o3_image_list(
    req: GenerationRequest,
    entry: ModelEntry,
    has_video: bool,
    is_video_edit: bool,
) -> list[dict[str, Any]]:
    """按 entry.image_input_slots 顺序 + max_count 累计 pos 收集 input_assets,
    每张图按 slot.key 映射 type (first_frame / end_frame / 无),然后落地 doc §3.2
    互斥规则：视频编辑移除首尾帧并保留通用参考；有视频时最多 4 张图，
    无视频时最多 7 张。缺少首帧时必须丢弃尾帧，否则上游会反复重试。
    """
    images: list[dict[str, Any]] = []
    pos = 0
    for slot in entry.image_input_slots:
        type_value = _KLING_O3_SLOT_TYPE.get(slot.key)
        for j in range(slot.max_count):
            idx = pos + j
            if idx >= len(req.input_assets):
                break
            asset = req.input_assets[idx]
            # doc §3.4: 接受 URL 或裸 base64;_kling_image_url 优先生产 presigned,
            # dev localhost host 降级 base64 (避免上游访问 localhost 失败)
            url = _kling_image_url(asset)
            if not url:
                continue
            item: dict[str, Any] = {"image_url": url}
            if type_value:
                item["type"] = type_value
            images.append(item)
        pos += slot.max_count

    if is_video_edit:
        # base 模式仅丢 typed frames,无 type 通用参考保留
        images = [it for it in images if "type" not in it]
    elif has_video and any(it.get("type") == "end_frame" for it in images):
        raise ProviderError(
            INVALID_REQUEST,
            KLING_O3_REFERENCE_VIDEO_TAIL_FRAME_ERROR,
            raw={"unsupported_combination": "video_list+image_tail"},
        )

    cap = 4 if has_video else 7
    if len(images) > cap:
        kept: list[dict[str, Any]] = []
        # 第一轮:严格按顺序填到 cap;第二轮:把被砍掉的首尾帧补回(优先保 typed)
        kept = images[:cap]
        for it in images[cap:]:
            if it.get("type") in ("first_frame", "end_frame"):
                # 在 kept 里找一个无 type 的项替换它,保 typed
                for k_idx in range(len(kept) - 1, -1, -1):
                    if "type" not in kept[k_idx]:
                        kept[k_idx] = it
                        break
        images = kept

    first_count = sum(1 for it in images if it.get("type") == "first_frame")
    end_count = sum(1 for it in images if it.get("type") == "end_frame")
    if end_count and not first_count:
        # doc §3.2「暂不支持仅尾帧」§3.7 实证为真硬约束 → silently 丢防空跑
        images = [it for it in images if it.get("type") != "end_frame"]

    return images


def _build_kling_o3_video_list(p: dict[str, Any]) -> list[dict[str, Any]]:
    """从 params.video_list 透传 video 输入(spec §5.3 决策:维持 params 路径不引入
    req.video_input_assets)。Normalize 出 {video_url, refer_type, keep_original_sound?}。
    上游硬上限 1 段(doc §3.3)。

    视频只支持可公网下载的 URL，无法内联。提前拒绝本机和容器内网地址。
    """
    raw = p.get("video_list")
    if not isinstance(raw, list) or not raw:
        return []
    out: list[dict[str, Any]] = []
    for item in raw[:1]:
        if not isinstance(item, dict) or "video_url" not in item:
            continue
        video_url = str(item["video_url"])
        # last-mile defense:防 CLI / API 直调路径传 localhost video URL。
        # urlparse 对任意字符串都不会 raise(返 ParseResult,非 URL 时 hostname=None),
        # 所以这里无需 try/except — None host 不会命中 LOCAL_URL_HOSTS 自然跳过。
        host = (urlparse(video_url).hostname or "").lower()
        if host in LOCAL_URL_HOSTS:
            raise ValueError(
                f"kling-v3-omni video_url host={host!r} 上游 modelverse 无法访问 "
                f"(dev MinIO 不公网);生产环境用 US3 公网 URL 才能跑通 video reference"
            )
        normalized: dict[str, Any] = {
            "video_url": video_url,
            "refer_type": item.get("refer_type", "feature"),
        }
        if "keep_original_sound" in item:
            normalized["keep_original_sound"] = item["keep_original_sound"]
        out.append(normalized)
    return out


def _kling_o3_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """kling-v3-omni:文档协议不同于通用 video submit。

    8 阶段(spec §5):
    1. input section (prompt + 可选 negative_prompt)
    2. 收集 video_list (先于 image_list,影响后续 has_video / is_video_edit 判断)
    3. 收集 image_list (按 slot.key → type 映射 + 互斥规则)
    4. parameters 基本字段 (mode / duration / sound)
    5. aspect_ratio: refer_type=base 时省略
    6. duration: 有 video 时 last-mile 砍到 ≤10
    7. multi_shot 透传(multi_prompt[i].duration 强转 string,防 CLI 路径绕过)
    8. 可选透传 image_list / video_list / watermark_enabled / external_task_id
    """
    p = req.params

    # 1. input section
    input_section: dict[str, Any] = {
        "prompt": KLING_O3_MULTI_SHOT_PLACEHOLDER if p.get("multi_shot") else req.prompt
    }
    if p.get("negative_prompt"):
        input_section["negative_prompt"] = str(p["negative_prompt"])

    # 2. video_list (先于 image_list)
    video_list = _build_kling_o3_video_list(p)
    has_video = bool(video_list)
    is_video_edit = has_video and video_list[0].get("refer_type") == "base"

    # 3. image_list
    image_list = _build_kling_o3_image_list(req, entry, has_video, is_video_edit)

    # 4. parameters 基本字段
    parameters: dict[str, Any] = {
        "mode": p.get("mode", "pro"),
        "duration": int(p.get("duration", 5)),
        # last-mile: 有 video 时 sound 必 off (doc §3.3 + §3.7 防御 CLI 绕过)
        "sound": "off" if has_video else p.get("sound", "off"),
    }

    # 5. aspect_ratio: refer_type=base 时 doc §3.1 可省略 (输出与原视频等长等比)
    if not is_video_edit:
        parameters["aspect_ratio"] = p.get("aspect_ratio", "16:9")

    # 6. duration: 有 video 时上限 10 (doc §3.2);base 模式 doc §3.3 无效则不发
    if is_video_edit:
        del parameters["duration"]
    elif has_video and parameters["duration"] > 10:
        parameters["duration"] = 10

    # 7. multi_shot 透传 + 两条实证硬约束 last-mile（前端已拦,这里防 CLI 直发
    #    让 worker 空跑 11 分钟）
    if p.get("multi_shot"):
        if has_video:
            # 多镜头与参考视频同时提交会触发上游反复重试。
            raise ProviderError(
                INVALID_REQUEST,
                "多镜头自定义与参考视频不能同时用，请去掉参考视频或关闭多镜头",
                raw={"unsupported_combination": "multi_shot+video_list"},
            )
        parameters["multi_shot"] = True
        if "shot_type" in p:
            parameters["shot_type"] = p["shot_type"]
        if "multi_prompt" in p and isinstance(p["multi_prompt"], list):
            multi_prompt: list[dict[str, Any]] = []
            for index, item in enumerate(p["multi_prompt"]):
                if not isinstance(item, dict):
                    continue
                shot_prompt = item.get("prompt")
                if not isinstance(shot_prompt, str):
                    raise ProviderError(
                        INVALID_REQUEST,
                        f"multi_prompt[{index}].prompt must be a string",
                    )
                normalized_prompt = shot_prompt.strip()
                if not normalized_prompt:
                    raise ProviderError(
                        INVALID_REQUEST,
                        f"multi_prompt[{index}].prompt must not be empty",
                    )
                if len(normalized_prompt) > KLING_O3_MULTI_PROMPT_MAX_LENGTH:
                    raise ProviderError(
                        INVALID_REQUEST,
                        f"multi_prompt[{index}] must be <= "
                        f"{KLING_O3_MULTI_PROMPT_MAX_LENGTH} chars",
                    )
                # last-mile: doc §3.1 要求 duration 必须 string；prompt 与 service
                # 用同一 trim 结果，避免空白绕过长度校验后仍被发给上游。
                normalized_item = {**item, "duration": str(item["duration"])}
                normalized_item["prompt"] = normalized_prompt
                multi_prompt.append(normalized_item)
            # 自定义分镜总时长必须与视频时长一致。
            shots_total = sum(int(item["duration"]) for item in multi_prompt)
            if shots_total != parameters["duration"]:
                raise ProviderError(
                    INVALID_REQUEST,
                    f"各镜头时长之和 {shots_total} 秒需要等于总时长 "
                    f"{parameters['duration']} 秒，请调整分镜时长或总时长",
                    raw={
                        "multi_prompt_duration_sum": shots_total,
                        "duration": parameters["duration"],
                    },
                )
            parameters["multi_prompt"] = multi_prompt

    # 总是显式发送水印选项，缺省时使用模型配置。
    if image_list:
        parameters["image_list"] = image_list
    if video_list:
        parameters["video_list"] = video_list
    wm_default = bool(entry.default_params.get("watermark_enabled", False))
    parameters["watermark_enabled"] = bool(p.get("watermark_enabled", wm_default))
    if p.get("external_task_id"):
        parameters["external_task_id"] = str(p["external_task_id"])

    return {
        "model": entry.backend_model_id,
        "input": input_section,
        "parameters": parameters,
    }


# ---------- ModelEntry 行 ----------

ENTRY_KLING_V3 = ModelEntry(
    logical_id="kling-v3",  # 注意：全小写
    backend_model_id="kling-v3",
    kind="text_to_video",
    display_name="可灵 v3（快手）",
    description=(
        "快手可灵 v3 文生视频。中文提示理解出色、电影感强；标准档 720p、专业档 1080p 可选。"
    ),
    supported_params={
        "mode": ["std", "pro"],
        "aspect_ratio": ["16:9", "9:16", "1:1"],
        # doc: t2v / i2v 3~15 整数全集
        "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        "sound": ["on", "off"],
    },
    # doc default mode=std / aspect_ratio=16:9 / duration=5 / sound=off
    default_params={
        "mode": "std",
        "aspect_ratio": "16:9",
        "duration": 5,
        "sound": "off",
    },
    video_submit_builder=_kling_v3_submit,
    # kling-v3（非 Omni）多镜头上游支持未实证，不冒进透传；实证后再开
    # （参考 _kling_o3_submit stage-7）。曾标 supports_multi_shot=True 但
    # _kling_v3_submit 只透传 5 个固定字段——前端 MultiShotEditor 收的分镜全部
    # 静默丢弃，占位文案成为发给上游的唯一 prompt。
)

ENTRY_KLING_V3_I2V = ModelEntry(
    logical_id="kling-v3-i2v",
    backend_model_id="kling-v3",
    kind="image_to_video",
    display_name="Kling v3 (Image to Video)",
    description="可灵 v3 图生视频。标准 / 专业双档可选；支持首尾帧过渡。",
    supported_params={
        "mode": ["std", "pro"],
        "aspect_ratio": ["16:9", "9:16", "1:1"],
        # doc: i2v 也支持 3~15 整数全集
        "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        "sound": ["on", "off"],
    },
    default_params={
        "mode": "std",
        "aspect_ratio": "16:9",
        "duration": 5,
        "sound": "off",
    },
    video_submit_builder=_kling_i2v_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="视频开头那一帧；必传。",
            max_bytes=MAX_STRICT_IMAGE_INPUT_BYTES,
            allowed_mime_types=STRICT_JPEG_PNG_IMAGE_MIME_TYPES,
            min_width=300,
            min_height=300,
            min_aspect_ratio=1 / 2.5,
            max_aspect_ratio=2.5,
        ),
        ImageSlot(
            key="image_tail",
            label="尾帧",
            required=False,
            description="可选；给了，画面会从首帧自然过渡到尾帧。",
            max_bytes=MAX_STRICT_IMAGE_INPUT_BYTES,
            allowed_mime_types=STRICT_JPEG_PNG_IMAGE_MIME_TYPES,
            min_width=300,
            min_height=300,
            min_aspect_ratio=1 / 2.5,
            max_aspect_ratio=2.5,
        ),
    ),
)

ENTRY_KLING_V2_6_I2V = ModelEntry(
    logical_id="Kling-v2.6-I2V",
    backend_model_id="kling-v2-6",
    kind="image_to_video",
    display_name="可灵 v2.6 I2V（快手）",
    description="快手可灵 v2.6 图生视频，上一代。仅专业档；可选首尾帧。预算敏感时考虑。",
    supported_params={
        "mode": ["pro"],
        "aspect_ratio": ["16:9", "9:16", "1:1"],
        "duration": [5, 10],
    },
    default_params={},
    video_submit_builder=_kling_i2v_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="视频开头那一帧；必传。",
            max_bytes=MAX_STRICT_IMAGE_INPUT_BYTES,
            allowed_mime_types=STRICT_JPEG_PNG_IMAGE_MIME_TYPES,
            min_width=300,
            min_height=300,
            min_aspect_ratio=1 / 2.5,
            max_aspect_ratio=2.5,
        ),
        ImageSlot(
            key="image_tail",
            label="尾帧",
            required=False,
            description="可选；给了，画面会从首帧自然过渡到尾帧。",
            max_bytes=MAX_STRICT_IMAGE_INPUT_BYTES,
            allowed_mime_types=STRICT_JPEG_PNG_IMAGE_MIME_TYPES,
            min_width=300,
            min_height=300,
            min_aspect_ratio=1 / 2.5,
            max_aspect_ratio=2.5,
        ),
    ),
)

ENTRY_KLING_O1_I2V = ModelEntry(
    logical_id="Kling-O1-I2V",
    backend_model_id="kling-video-o1",
    kind="image_to_video",
    display_name="可灵 O1 I2V（快手）",
    description="快手可灵 O1 图生视频。多张参考图并列驱动；仅 5 / 10 秒；价格低于 v3。",
    supported_params={
        "mode": ["pro"],
        "aspect_ratio": ["16:9", "9:16", "1:1"],
        "duration": [5, 10],
    },
    video_submit_builder=_kling_o1_i2v_submit,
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
            description="可选；给了在首尾之间补间。",
        ),
    ),
)

ENTRY_KLING_O1 = ModelEntry(
    logical_id="Kling-O1",
    backend_model_id="kling-video-o1",
    kind="text_to_video",
    display_name="可灵 O1",
    description="快手可灵 O1 文生视频。仅专业档、仅 5 / 10 秒；价格低于 v3，预算敏感时备选。",
    supported_params={
        "mode": ["pro"],
        "aspect_ratio": ["16:9", "9:16", "1:1"],
        "duration": [5, 10],
    },
)

ENTRY_KLING_O3 = ModelEntry(
    logical_id="Kling-O3",
    backend_model_id="kling-v3-omni",
    kind="text_to_video",
    display_name="可灵 v3 Omni（多模态视频生成）",
    description=(
        "快手可灵 v3 Omni 多模态视频生成。同时吃首帧 / 尾帧 / 多张参考图 / 参考视频 / "
        "编辑视频，由提示词串起来。当下最灵活的视频生成入口。"
    ),
    # supported_params 含 video toggle 2 字段（refer_type / keep_original_sound）,
    # 让 UI 在 video slot 旁渲染 chip。**watermark_enabled 不暴露 UI**:内部团队
    # 一律默认不要水印,builder 强发 false(见 _kling_o3_submit § 8)。doc §3.1 真源。
    supported_params={
        "mode": ["pro", "std"],
        "aspect_ratio": ["16:9", "9:16", "1:1"],
        "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        "sound": ["off", "on"],
        "refer_type": ["feature", "base"],
        "keep_original_sound": ["no", "yes"],
    },
    default_params={
        "mode": "pro",
        "aspect_ratio": "16:9",
        "duration": 5,
        "sound": "off",
        "refer_type": "feature",
        "keep_original_sound": "no",
        "watermark_enabled": False,  # builder 默认值;UI 不暴露 chip,内部默认无水印
    },
    # refer_type / keep_original_sound 是前端拼 params.video_list 用的 chip 字段,
    # 不该以顶层字段出现在上游 parameters;default_params 保留供前端读默认值,
    # 但 provider 的 merge_defaults_into_params 按此集合跳过。
    ui_only_params=frozenset({"refer_type", "keep_original_sound"}),
    # doc §3.1: prompt / negative_prompt 各最多 2500 字符。前端 PromptForm 据此设
    # textarea maxLength + 字符计数(避免上游 400 + 误导用户输 4000 字)。
    prompt_max_length=2500,
    negative_prompt_max_length=2500,
    video_submit_builder=_kling_o3_submit,
    # 3 槽设计（spec §4.1）：按 slot.key 映射 image_list[i].type；前端按 max_count
    # 决定 InputAssetPicker (=1) / MultiAssetPicker (>1)。总和上限 7（含首尾）
    # 与 doc §3.2 对齐；有 video 时 builder last-mile 砍到 4。
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=False,
            description="视频开头那一帧；可选。",
            max_count=1,
            max_bytes=KLING_O3_IMAGE_INPUT_MAX_BYTES,
            allowed_mime_types=STRICT_JPEG_PNG_IMAGE_MIME_TYPES,
            min_width=300,
            min_height=300,
            min_aspect_ratio=1 / 2.5,
            max_aspect_ratio=2.5,
        ),
        ImageSlot(
            key="image_tail",
            label="尾帧",
            required=False,
            description="视频结尾那一帧；可选。给了画面会从首帧自然过渡到尾帧。",
            max_count=1,
            max_bytes=KLING_O3_IMAGE_INPUT_MAX_BYTES,
            allowed_mime_types=STRICT_JPEG_PNG_IMAGE_MIME_TYPES,
            min_width=300,
            min_height=300,
            min_aspect_ratio=1 / 2.5,
            max_aspect_ratio=2.5,
        ),
        ImageSlot(
            key="reference_image",
            label="参考图",
            required=False,
            description=(
                "风格 / 角色 / 场景参考图；多张并列。"
                "无视频参考时合计（含首尾帧）≤7 张，有视频参考时合计 ≤4 张。"
            ),
            max_count=5,
            max_bytes=KLING_O3_IMAGE_INPUT_MAX_BYTES,
            allowed_mime_types=STRICT_JPEG_PNG_IMAGE_MIME_TYPES,
            min_width=300,
            min_height=300,
            min_aspect_ratio=1 / 2.5,
            max_aspect_ratio=2.5,
        ),
    ),
    video_input_slots=(
        VideoSlot(
            key="reference_video",
            label="参考视频",
            required=False,
            description=(
                "一段 MP4/MOV，3–10 秒，24–60 fps，宽高均为 720–2160px，≤200MB。模式可选：参考"
                "（按风格/特征生成）或编辑（在原视频上修改；输出与原视频等长，自动忽略"
                "时长/比例设置）。"
            ),
            min_width=KLING_O3_REFERENCE_VIDEO_MIN_DIMENSION,
            min_height=KLING_O3_REFERENCE_VIDEO_MIN_DIMENSION,
            max_width=KLING_O3_REFERENCE_VIDEO_MAX_DIMENSION,
            max_height=KLING_O3_REFERENCE_VIDEO_MAX_DIMENSION,
            min_fps=KLING_O3_REFERENCE_VIDEO_MIN_FPS,
            max_fps=KLING_O3_REFERENCE_VIDEO_MAX_FPS,
        ),
    ),
    supports_negative_prompt=True,
    supports_multi_shot=True,
)

ENTRY_KLING_V2_6_T2V = ModelEntry(
    logical_id="Kling-v2.6-T2V",
    backend_model_id="kling-v2-6",
    kind="text_to_video",
    display_name="可灵 v2.6 T2V",
    description="快手可灵 v2.6 文生视频，上一代。仅专业档、仅 5 / 10 秒；预算敏感时备选。",
    supported_params={
        "mode": ["pro"],
        "aspect_ratio": ["16:9", "9:16", "1:1"],
        "duration": [5, 10],
    },
)
