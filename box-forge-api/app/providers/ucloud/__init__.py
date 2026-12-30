"""UCloud 模型注册表（按模型族拆分）— 公共 re-export 表面。

外部一律从 `app.providers.ucloud_models` import；后者是本包的兼容 shim，
转发到此处。本包内部按模型族分文件：

- `_common.py`：共享类型 / 通用 builder / 跨族 helper
- `_registry.py`：MODELS 列表 + list_enabled / get_by_logical_id
- `gpt_image.py` / `qwen_image.py` / `doubao.py` / `flux.py` / `gemini.py` /
  `stepfun.py`
- `veo.py` / `sora.py` / `kling.py` / `wan.py` / `hailuo.py` / `vidu.py`

`MODELS` 列表的顺序与拆分前完全一致——这一点 tests 与 SLA benchmark 都依赖。
"""

from __future__ import annotations

from app.providers.ucloud._common import (
    ImageBodyBuilder,
    ImageSlot,
    ModelEntry,
    TtsBodyBuilder,
    TtsConfig,
    TtsVoice,
    VideoSlot,
    VideoSubmitBuilder,
    _apply_image_slots,
    _generic_image_body,
    _generic_video_submit,
    _image_edit_single_body,
    derive_capability,
    derive_vendor,
    merge_defaults_into_params,
    to_model_info,
)
from app.providers.ucloud._registry import (
    MODELS,
    get_by_logical_id,
    list_enabled,
)
from app.providers.ucloud.doubao import (
    _doubao_seedream_body,
    _doubao_seedream_edit_body,
    _seedance_content_submit,
)
from app.providers.ucloud.flux import (
    _flux_2_pro_body,
    _flux_kontext_max_common_params,
    _flux_kontext_multi_body,
    _flux_kontext_pro_body,
    _flux_kontext_t2i_body,
    _flux_pro_1_1_body,
)
from app.providers.ucloud.gpt_image import (
    _gpt_image_2_body,
    _gpt_image_edit_body,
)
from app.providers.ucloud.hailuo import (
    _hailuo_23_i2v_submit,
    _hailuo_23_t2v_submit,
)
from app.providers.ucloud.index_tts import (
    _index_tts_infer_payload,
    _index_tts_speech_body,
)
from app.providers.ucloud.kling import (
    _kling_i2v_submit,
    _kling_o1_i2v_submit,
    _kling_o3_submit,
    _kling_v3_submit,
)
from app.providers.ucloud.minimax_speech import _minimax_t2a_body
from app.providers.ucloud.qwen_image import _qwen_image_body
from app.providers.ucloud.qwen_tts import _qwen_tts_body
from app.providers.ucloud.sora import (
    _sora2_i2v_submit,
    _sora_2_t2v_submit,
)
from app.providers.ucloud.veo import (
    _veo_31_i2v_submit,
    _veo_31_submit,
)
from app.providers.ucloud.vidu import (
    _vidu_i2v_submit,
    _vidu_start_end_i2v_submit,
    _vidu_t2v_submit,
)
from app.providers.ucloud.wan import (
    _wan27_image_body,
    _wan_22_25_i2v_submit,
    _wan_26_i2v_submit,
    _wan_26_t2v_submit,
)

__all__ = [
    "MODELS",
    "ImageBodyBuilder",
    "ImageSlot",
    "ModelEntry",
    "TtsBodyBuilder",
    "TtsConfig",
    "TtsVoice",
    "VideoSlot",
    "VideoSubmitBuilder",
    "_apply_image_slots",
    "_doubao_seedream_body",
    "_doubao_seedream_edit_body",
    "_flux_2_pro_body",
    "_flux_kontext_max_common_params",
    "_flux_kontext_multi_body",
    "_flux_kontext_pro_body",
    "_flux_kontext_t2i_body",
    "_flux_pro_1_1_body",
    "_generic_image_body",
    "_generic_video_submit",
    "_gpt_image_2_body",
    "_gpt_image_edit_body",
    "_hailuo_23_i2v_submit",
    "_hailuo_23_t2v_submit",
    "_image_edit_single_body",
    "_index_tts_infer_payload",
    "_index_tts_speech_body",
    "_kling_i2v_submit",
    "_kling_o1_i2v_submit",
    "_kling_o3_submit",
    "_kling_v3_submit",
    "_minimax_t2a_body",
    "_qwen_image_body",
    "_qwen_tts_body",
    "_seedance_content_submit",
    "_sora2_i2v_submit",
    "_sora_2_t2v_submit",
    "_veo_31_i2v_submit",
    "_veo_31_submit",
    "_vidu_i2v_submit",
    "_vidu_start_end_i2v_submit",
    "_vidu_t2v_submit",
    "_wan27_image_body",
    "_wan_22_25_i2v_submit",
    "_wan_26_i2v_submit",
    "_wan_26_t2v_submit",
    "derive_capability",
    "derive_vendor",
    "get_by_logical_id",
    "list_enabled",
    "merge_defaults_into_params",
    "to_model_info",
]
