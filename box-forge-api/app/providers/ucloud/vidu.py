"""生数科技 Vidu 系（视频）。

- t2v：parameters.vidu_type=text2video，model=viduq2
- i2v：input.first_frame_url + parameters.vidu_type=img2video
- start-end i2v：input.first_frame_url + last_frame_url + vidu_type=start-end2video

模型实例（model 字段值）由 vidu_model 参数动态指定（viduq2-pro / -turbo / -pro-fast /
viduq3-pro）；entry.backend_model_id 是默认值。
"""

from __future__ import annotations

from typing import Any

from app.core.upload_limits import LEGACY_IMAGE_INPUT_MIME_TYPES, MAX_STRICT_IMAGE_INPUT_BYTES
from app.providers.base import GenerationRequest
from app.providers.exceptions import INVALID_REQUEST, ProviderError
from app.providers.ucloud._common import ImageSlot, ModelEntry, VideoSlot

VIDU_START_END_MIN_DIMENSION_RATIO = 0.8
VIDU_START_END_MAX_DIMENSION_RATIO = 1.25


def vidu_start_end_mismatch_message(first: tuple[int, int], tail: tuple[int, int]) -> str:
    """首尾帧尺寸不匹配时给用户看的说明——提交时校验与 worker 侧兜底共用。

    这条约束在 generation_service（提交时早拒）和 persist（兜底老资产缺尺寸
    metadata、以及绕过 UI 的调用）各校验一次。文案放这里是为了让用户不会因为
    「哪一层先抓到」而看到两种说法。
    """
    return (
        "首尾帧尺寸不接近："
        f"首帧 {first[0]}×{first[1]}px，尾帧 {tail[0]}×{tail[1]}px。"
        "Vidu 要求两张图的宽、高比例分别在 "
        f"{VIDU_START_END_MIN_DIMENSION_RATIO}–{VIDU_START_END_MAX_DIMENSION_RATIO} 之间；"
        "建议调整为相同分辨率后再生成。"
    )


def vidu_start_end_dimensions_compatible(first: tuple[int, int], tail: tuple[int, int]) -> bool:
    """Vidu 首尾帧要求宽、高各自的 first/tail 比例都落在 0.8..1.25。"""
    first_width, first_height = first
    tail_width, tail_height = tail
    if min(first_width, first_height, tail_width, tail_height) <= 0:
        return False
    width_ratio = first_width / tail_width
    height_ratio = first_height / tail_height
    return (
        VIDU_START_END_MIN_DIMENSION_RATIO <= width_ratio <= VIDU_START_END_MAX_DIMENSION_RATIO
        and VIDU_START_END_MIN_DIMENSION_RATIO <= height_ratio <= VIDU_START_END_MAX_DIMENSION_RATIO
    )


# viduq2-pro-fast 上游限制:doc Vidu-Img2Video / StartEnd2Video 明确 fast 不支持
# 540p / 360p;用户在 q2-pro 选了 540p 后切到 fast 时 supported_params 静态字典无
# 法 per-sub-model 分支,会让 chip 仍激活但上游 400。helper last-mile 兜底改 720p。
# 仅在 vidu_model == "viduq2-pro-fast" 触发;其它子模型透传。
def _adjust_vidu_fast_resolution(vidu_model: str, resolution: str) -> str:
    if vidu_model == "viduq2-pro-fast" and resolution in ("540p", "360p"):
        return "720p"
    return resolution


def _vidu_t2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Vidu 文生视频：必传 parameters.vidu_type="text2video"，model 用 viduq2。"""
    p = req.params
    parameters: dict[str, Any] = {
        "vidu_type": "text2video",
        "duration": int(p.get("duration", 5)),
    }
    for key in ("aspect_ratio", "resolution"):
        if key in p:
            parameters[key] = p[key]
    if "seed" in p:
        parameters["seed"] = int(p["seed"])
    if "bgm" in p:
        parameters["bgm"] = bool(p["bgm"])
    if "guidance_scale" in p:
        parameters["guidance_scale"] = float(p["guidance_scale"])
    return {
        "model": entry.backend_model_id,
        "input": {"prompt": req.prompt},
        "parameters": parameters,
    }


def _vidu_i2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Vidu 图生视频：input.first_frame_url + parameters.vidu_type=img2video。

    模型实例（model 字段值）由 supported_params 暴露：viduq2-pro / viduq2-turbo /
    viduq2-pro-fast / viduq3-pro。我们 entry.backend_model_id 是默认值，前端 chip 选其它。

    note: 上游文档明确「movement_amplitude 对 q2、q3 模型不生效」——当前所有暴露
    的 vidu_model 都是 q2/q3 系，故不再传该参数（也不在 supported_params 暴露假按钮）。

    音频字段（bgm/audio/voice_id）doc 注：
    - bgm: q3 不生效（仍透传；上游自动忽略）
    - audio: q3-pro 强制 true 不可关；q2 系 default false 可开
    - voice_id: 仅当 audio=true 且非 q3 时生效（doc 明示「q3 模型 voice_id 不生效」）
    builder last-mile：
    - vidu_model=viduq3-pro 时 audio 强制 true（保险，不让用户被 doc 限制坑）
    - vidu_model=viduq3-pro 时 voice_id 不发上游（q3 doc 注不生效，发了浪费 + 误导）
    voice_id 走前端 VoiceSelect（302 个音色按语言 grouped dropdown），数据源
    viduVoices.ts；仅 q2 系 + audio=true 时 UI 暴露 dropdown。
    """
    p = req.params
    vidu_model = p.get("vidu_model", entry.backend_model_id)
    parameters: dict[str, Any] = {
        "vidu_type": "img2video",
        "duration": int(p.get("duration", 5)),
        "resolution": _adjust_vidu_fast_resolution(vidu_model, p.get("resolution", "720p")),
    }
    if "seed" in p:
        parameters["seed"] = int(p["seed"])
    if "bgm" in p:
        parameters["bgm"] = bool(p["bgm"])
    if "audio" in p:
        parameters["audio"] = bool(p["audio"])
    if vidu_model == "viduq3-pro":
        # doc: q3-pro audio 默认 true 且不可关闭——last-mile 强制
        parameters["audio"] = True
    # voice_id 仅 q2 系生效（doc 明示「q3 模型 voice_id 不生效」），q3 时 silently 不发
    if p.get("voice_id") and vidu_model != "viduq3-pro":
        parameters["voice_id"] = str(p["voice_id"])
    body: dict[str, Any] = {
        "model": vidu_model,
        "input": {"prompt": req.prompt},
        "parameters": parameters,
    }
    if entry.image_input_slots:
        slot = entry.image_input_slots[0]
        if req.input_assets:
            asset = req.input_assets[0]
            url = asset.data_url or asset.presigned_url
            if url:
                body["input"]["first_frame_url"] = url
        if "first_frame_url" not in body["input"] and slot.required:
            raise ValueError("vidu img2video requires first_frame_url")
    return body


def _vidu_start_end_i2v_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Vidu 首尾帧生视频：input.first_frame_url + input.last_frame_url（必传两张）。"""
    p = req.params
    vidu_model = p.get("vidu_model", entry.backend_model_id)
    parameters: dict[str, Any] = {
        "vidu_type": "start-end2video",
        "duration": int(p.get("duration", 5)),
        "resolution": _adjust_vidu_fast_resolution(vidu_model, p.get("resolution", "720p")),
    }
    if "seed" in p:
        parameters["seed"] = int(p["seed"])
    if "bgm" in p:
        parameters["bgm"] = bool(p["bgm"])
    if "movement_amplitude" in p:
        parameters["movement_amplitude"] = str(p["movement_amplitude"])
    body: dict[str, Any] = {
        "model": vidu_model,
        "input": {"prompt": req.prompt},
        "parameters": parameters,
    }
    if entry.image_input_slots:
        if len(req.input_assets) < 2:
            raise ValueError(
                "vidu start-end2video requires both first_frame_url and last_frame_url"
            )
        asset0 = req.input_assets[0]
        asset1 = req.input_assets[1]
        first_frame_url = asset0.data_url or asset0.presigned_url
        last_frame_url = asset1.data_url or asset1.presigned_url
        if not first_frame_url or not last_frame_url:
            raise ValueError(
                "vidu start-end2video requires both first_frame_url and last_frame_url"
            )
        body["input"]["first_frame_url"] = first_frame_url
        body["input"]["last_frame_url"] = last_frame_url
    return body


def _first_url_for_mime(req: GenerationRequest, prefix: str) -> str:
    for asset in req.input_assets:
        if not asset.asset_id:
            continue
        if asset.mime_type.startswith(prefix):
            url = asset.presigned_url or asset.data_url
            if url:
                return url
    return ""


def _vidu_lip_sync_submit(req: GenerationRequest, entry: ModelEntry) -> dict[str, Any]:
    """Vidu 对口型：已有视频 + 文本/音频 → 口型同步视频。

    前端主路径把 video/audio 上传为 input asset 后取 presigned URL 写入 params，
    避免把大视频/音频塞进 generation.input_asset_ids。builder 仍保留 input_assets
    fallback，方便 CLI / 测试直接组装请求。
    """
    p = req.params
    mode = str(p.get("lip_sync_mode", "text"))
    video_url = str(p.get("video_url") or _first_url_for_mime(req, "video/"))
    if not video_url:
        raise ValueError("Vidu/LipSync requires input.video_url")

    input_section: dict[str, Any] = {"video_url": video_url}
    parameters: dict[str, Any] = {"vidu_type": "lip-sync"}

    if mode == "audio":
        audio_url = str(p.get("audio_url") or _first_url_for_mime(req, "audio/"))
        if not audio_url:
            raise ValueError("Vidu/LipSync audio mode requires input.audio_url")
        input_section["audio_url"] = audio_url
    else:
        text = req.prompt.strip()
        if not text:
            raise ValueError("Vidu/LipSync text mode requires input.text")
        input_section["text"] = text
        if "speed" in p:
            parameters["speed"] = float(p["speed"])
        voice_id = str(p.get("voice_id") or "").strip()
        if not voice_id:
            raise ProviderError(INVALID_REQUEST, "Vidu/LipSync text mode requires voice_id")
        parameters["voice_id"] = voice_id
        if "volume" in p:
            parameters["volume"] = int(p["volume"])

    if entry.image_input_slots:
        ref_photo_url = _first_url_for_mime(req, "image/")
        if ref_photo_url:
            input_section["ref_photo_url"] = ref_photo_url

    return {
        "model": entry.backend_model_id,
        "input": input_section,
        "parameters": parameters,
    }


# ---------- ModelEntry 行 ----------

ENTRY_VIDU_I2V = ModelEntry(
    logical_id="Vidu/ImageToVideo",
    backend_model_id="viduq2-pro",  # 默认；vidu_model 参数可改 viduq3-pro 等
    kind="image_to_video",
    display_name="Vidu 图生视频",
    description=(
        "生数科技 Vidu 图生视频。q3-pro 自带音视频直出；q2 系单价更低速度更快。一张图变动效。"
    ),
    # duration / resolution 取 q2 系列的完整集（1-10 秒、540/720/1080p）；
    # 720p 放首作前端默认。q3-pro 文档支持 1-16 秒和 2K，目前 supported_params 是
    # 静态字典无法按 vidu_model 分支，q3-pro 用户暂用 q2 公约集（动态分支属另一档工程）。
    supported_params={
        "vidu_model": ["viduq2-pro", "viduq2-turbo", "viduq2-pro-fast", "viduq3-pro"],
        "duration": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
        "resolution": ["720p", "540p", "1080p"],
        # bgm: q3 不生效（builder 仍透传），doc default false
        "bgm": [False, True],
        # audio: 音视频直出，doc q2 系 default false；q3-pro builder 强制 true
        "audio": [False, True],
    },
    # doc default duration=5 / resolution=720p / bgm=false / audio=false
    default_params={
        "duration": 5,
        "resolution": "720p",
        "bgm": False,
        "audio": False,
    },
    video_submit_builder=_vidu_i2v_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="视频起手帧；必传。",
            min_aspect_ratio=1 / 4,
            max_aspect_ratio=4,
        ),
    ),
    supports_seed=True,
    # doc Vidu-Img2Video input.prompt 最长 2000 字符
    prompt_max_length=2000,
)

ENTRY_VIDU_START_END = ModelEntry(
    logical_id="Vidu/StartEnd2Video",
    backend_model_id="viduq2-pro",
    kind="image_to_video",
    display_name="Vidu 首尾帧生视频",
    description=(
        "Vidu 首尾帧过渡。给开始和结尾两张图，模型补完中间的动画过程；适合转场 / 角色变化镜头。"
    ),
    # q2 和 q3-pro 共用首尾帧参数。q2-pro-fast 不支持 540p，由 builder 回退到 720p。
    supported_params={
        "vidu_model": ["viduq2-pro", "viduq2-turbo", "viduq2-pro-fast", "viduq3-pro"],
        "duration": [1, 2, 3, 4, 5, 6, 7, 8],
        "resolution": ["720p", "540p", "1080p"],
        # doc Vidu-StartEnd2Video parameters.bgm 默认 false,与 i2v/t2v 一致
        "bgm": [False, True],
        "movement_amplitude": ["auto", "small", "medium", "large"],
    },
    default_params={
        "duration": 5,
        "resolution": "720p",
        "bgm": False,
        "movement_amplitude": "auto",
    },
    video_submit_builder=_vidu_start_end_i2v_submit,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="首帧",
            required=True,
            description="视频起手帧；建议与尾帧保持相同分辨率。",
        ),
        ImageSlot(
            key="image_tail",
            label="尾帧",
            required=True,
            description="视频结尾帧；建议与首帧保持相同分辨率。",
        ),
    ),
    supports_seed=True,
    # doc Vidu-StartEnd2Video input.prompt 最长 2000 字符
    prompt_max_length=2000,
)

ENTRY_VIDU_T2V = ModelEntry(
    logical_id="Vidu/Text2Video",
    backend_model_id="viduq2",
    kind="text_to_video",
    display_name="Vidu 文生视频",
    description="生数科技 Vidu 文生视频。中性写实风格；最短可生 1 秒短片，速度快。",
    # viduq2 文档：duration 1-10 整数、resolution 540/720/1080p；720p 放首作默认。
    supported_params={
        "aspect_ratio": ["16:9", "9:16", "1:1", "3:4", "4:3"],
        "resolution": ["720p", "540p", "1080p"],
        "duration": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
        # doc default bgm=false；档位选项暴露给 chip
        "bgm": [False, True],
        # 平台为 guidance_scale 提供五个预设档位。
        "guidance_scale": [1.0, 2.5, 5.0, 7.5, 10.0],
    },
    # doc default aspect_ratio=16:9 / resolution=720p / duration=5 / bgm=false
    default_params={
        "aspect_ratio": "16:9",
        "resolution": "720p",
        "duration": 5,
        "bgm": False,
        "guidance_scale": 2.5,
    },
    video_submit_builder=_vidu_t2v_submit,
    supports_seed=True,
    # doc Vidu-Text2Video input.prompt 最长 2000 字符
    prompt_max_length=2000,
)

ENTRY_VIDU_LIP_SYNC = ModelEntry(
    logical_id="Vidu/LipSync",
    backend_model_id="vidu-lip-sync",
    kind="text_to_video",
    display_name="Vidu 对口型",
    description=(
        "已有视频对口型。上传一段人物视频，再用文本或音频驱动口型；"
        "单张图片口播可先用图生视频生成基础视频，再接本模型。"
    ),
    supported_params={
        "lip_sync_mode": ["text", "audio"],
        "speed": [0.5, 0.75, 1.0, 1.25, 1.5, 2.0],
        "volume": [0, 1, 2, 3, 5, 8, 10],
    },
    default_params={
        "lip_sync_mode": "text",
        "speed": 1.0,
        "volume": 0,
    },
    video_submit_builder=_vidu_lip_sync_submit,
    video_input_slots=(
        VideoSlot(
            key="video",
            label="原视频",
            required=True,
            description="需要匹配口型的人物视频；MP4 / MOV，≤200MB，建议 10-120 秒。",
        ),
    ),
    image_input_slots=(
        ImageSlot(
            key="ref_photo",
            label="人脸参考图",
            required=False,
            description="可选。多人脸视频里指定目标人物；请选清晰正脸。",
            max_bytes=MAX_STRICT_IMAGE_INPUT_BYTES,
            allowed_mime_types=LEGACY_IMAGE_INPUT_MIME_TYPES,
            min_width=192,
            min_height=192,
            max_width=4096,
            max_height=4096,
        ),
    ),
    prompt_max_length=2000,
)
