"""文本生成模型，使用 OpenAI 兼容的聊天接口。"""

from __future__ import annotations

from app.providers.ucloud._common import ImageSlot, ModelEntry, VideoSlot

TEXT_IMAGE_SLOT = ImageSlot(
    key="images",
    label="参考图",
    required=False,
    description="最多 10 张，模型会一起看",
    max_count=10,
)

# 文本模型看视频的时长窗口（秒，闭区间）。
TEXT_VIDEO_SECONDS: tuple[float, float] = (1.0, 120.0)

TEXT_VIDEO_SLOT = VideoSlot(
    key="video",
    label="视频",
    required=False,
    description="最长 2 分钟，画面和声音都会看",
)

ENTRY_QWEN3_7_PLUS = ModelEntry(
    logical_id="qwen3.7-plus",
    backend_model_id="qwen3.7-plus",
    kind="text_generation",
    display_name="通义千问 3.7 Plus",
    description="默认文本模型：写文案、改写、翻译、看图描述，出结果快",
    # 静默默认、不在界面显示：关深度思考；4096 约可写 6,000 字（spec §8 实验 2）。
    default_params={"enable_thinking": False, "max_tokens": 4096},
    image_input_slots=(TEXT_IMAGE_SLOT,),
)

ENTRY_GEMINI_3_8_FLASH = ModelEntry(
    logical_id="gemini-3.8-flash",
    backend_model_id="gemini-3.8-flash",
    kind="text_generation",
    display_name="Gemini 3.8 Flash（精细）",
    description="精细文本模型：格式要求严格时更稳，出结果较慢",
    # 模型推理也计入 max_tokens，给长输出和多图留足余量。
    default_params={"max_tokens": 8192},
    image_input_slots=(TEXT_IMAGE_SLOT,),
    # 带视频的请求使用原生 generateContent，以保留画面和音频。
    video_input_slots=(TEXT_VIDEO_SLOT,),
)
