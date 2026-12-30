"""Gemini 图像模型。保留旧 logical_id 以兼容历史作品和模型权限配置。"""

from __future__ import annotations

from app.core.upload_limits import MAX_STRICT_IMAGE_INPUT_BYTES
from app.providers.ucloud._common import ImageSlot, ModelEntry, VideoSlot

ENTRY_GEMINI_3_PRO_IMAGE = ModelEntry(
    logical_id="gemini-3-pro-image",
    backend_model_id="gemini-3-pro-image",
    kind="text_to_image",
    display_name="Gemini 3 Pro Image",
    description="Google Gemini 3 Pro Image。质量最高、指令跟随强；贵且慢，适合主稿。",
    supported_params={
        # 文档：1:1 / 2:3 / 3:2 / 3:4 / 4:3 / 4:5 / 5:4 / 9:16 / 16:9 / 21:9
        "aspect_ratio": [
            "1:1",
            "16:9",
            "9:16",
            "4:3",
            "3:4",
            "3:2",
            "2:3",
            "4:5",
            "5:4",
            "21:9",
        ],
        "imageSize": ["1K", "2K", "4K"],  # generationConfig.imageConfig.imageSize
    },
    # doc default aspectRatio=1:1 / imageSize=1K
    default_params={"aspect_ratio": "1:1", "imageSize": "1K"},
)

ENTRY_GEMINI_3_1_FLASH_IMAGE_PREVIEW = ModelEntry(
    logical_id="gemini-3.1-flash-image-preview",
    backend_model_id="gemini-3.1-flash-image",
    kind="text_to_image",
    display_name="Gemini 3.1 Flash Image",
    description="Google Gemini 3.1 Flash Image。速度快、价格低；大量试稿首选。",
    supported_params={
        # doc 10 个比例：1:1 / 2:3 / 3:2 / 3:4 / 4:3 / 4:5 / 5:4 / 9:16 / 16:9 / 21:9
        "aspect_ratio": [
            "1:1",
            "16:9",
            "9:16",
            "4:3",
            "3:4",
            "3:2",
            "2:3",
            "4:5",
            "5:4",
            "21:9",
        ],
        # doc 新增 "512"（0.5K）档；与 1K/2K/4K 并列
        "imageSize": ["512", "1K", "2K", "4K"],
    },
    # doc default aspectRatio=1:1 / imageSize=1K（"512" 是 0.5K 新增低档）
    default_params={"aspect_ratio": "1:1", "imageSize": "1K"},
)

# Gemini 系 edit 变体：复用 UCloudGeminiImageProvider；slots 走 inline_data parts
ENTRY_GEMINI_3_1_FLASH_IMAGE_PREVIEW_EDIT = ModelEntry(
    logical_id="gemini-3.1-flash-image-preview-edit",
    backend_model_id="gemini-3.1-flash-image",
    kind="text_to_image",
    display_name="Gemini 3.1 Flash Image（带参考图）",
    description="Gemini 3.1 Flash Image 带参考图。1 - 4 张参考图融合编辑；快速试稿。",
    supported_params={
        "aspect_ratio": ["1:1", "16:9", "9:16", "4:3", "3:4"],
    },
    default_params={"aspect_ratio": "1:1"},
    image_input_slots=(
        ImageSlot(
            key="reference_images",  # Gemini provider 自己消费 input_assets，key 仅前端用
            label="参考图",
            required=True,
            description="拖拽或点击上传，最多 4 张；首张必传。",
            max_count=4,
        ),
    ),
)

ENTRY_GEMINI_3_PRO_IMAGE_EDIT = ModelEntry(
    logical_id="gemini-3-pro-image-edit",
    backend_model_id="gemini-3-pro-image",
    kind="text_to_image",
    display_name="Gemini 3 Pro Image（带参考图）",
    description="Gemini 3 Pro Image 带参考图。高质量参考图融合，最多 3 张；适合主稿。",
    supported_params={
        "aspect_ratio": ["1:1", "16:9", "9:16"],
    },
    default_params={"aspect_ratio": "1:1"},
    image_input_slots=(
        ImageSlot(
            key="reference_images",
            label="参考图",
            required=True,
            description="拖拽或点击上传，最多 3 张；首张必传。",
            max_count=3,
        ),
    ),
)

ENTRY_GEMINI_OMNI_FLASH_EDIT = ModelEntry(
    logical_id="gemini-omni-flash-edit",
    backend_model_id="gemini-omni-flash-preview",
    kind="image_to_video",
    display_name="Gemini Omni 视频编辑",
    description=(
        "Google Gemini Omni 视频编辑。一段原视频（2-10 秒）+ 一句改法 + 可选参考图 → 新视频；"
        "改风格、换元素都行，保留原声、时长跟随原片，输出 720p。"
        "16:9 / 9:16 的视频效果最佳，其他画幅会被重新构图成横版。"
    ),
    # 视频编辑保留原时长，固定输出 720p，无法配置水印或种子。
    # 前端仍会按编辑形态下发 params.duration（useT2VForm 通用逻辑）——provider 直接忽略。
    supported_params={},
    default_params={},
    image_input_slots=(
        ImageSlot(
            key="reference_image",
            label="参考图",
            required=False,
            description="想替换进视频的元素（如换装 / 配色参考），可不传。",
            max_count=1,
            # worker persist.py 对本模型的参考图恒填 raw_bytes（needs_inline=True）——
            # 靠这个字段让 _validate_input_asset_constraints_for_slot 在提交前拦截，
            # 与 provider 里 raw_bytes 分支的纵深检查对齐同一 10MB 上限
            # （ucloud_gemini_omni_video.MAX_EDIT_IMAGE_INPUT_BYTES，review finding 1）。
            max_bytes=MAX_STRICT_IMAGE_INPUT_BYTES,
        ),
    ),
    video_input_slots=(
        VideoSlot(
            key="video",
            label="待编辑视频",
            required=True,
            description=(
                "选一段要修改的视频（2-10 秒、20MB 以内，MP4 / MOV）。16:9 / 9:16 画幅效果最佳。"
            ),
        ),
    ),
)
