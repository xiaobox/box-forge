"""向后兼容入口 — 真正定义已分散到 `app/providers/ucloud/<family>.py`。

外部代码（main.py / workers / tests / sla_benchmark / 其它 provider）保留
`from app.providers.ucloud_models import X` 这条 import 路径不变；本 shim
转发公共符号 + 两个被 tests 直接调用的 private builder。

新增模型 / 修改 builder 请改 `app/providers/ucloud/<family>.py`，**不要**
在本文件里加内容。
"""

from __future__ import annotations

from app.providers.ucloud import (
    MODELS,
    ImageSlot,
    ModelEntry,
    _generic_image_body,
    _generic_video_submit,
    get_by_logical_id,
    list_enabled,
    merge_defaults_into_params,
    to_model_info,
)

# 6 个公共符号 + 2 个被 tests/test_providers_ucloud_models 直接 import 的 private
# builder。其它 _* builder 已从 shim 移除：内部代码请直接 import
# `app.providers.ucloud.<family>`，避免 shim 重新膨胀。
__all__ = [
    "MODELS",
    "ImageSlot",
    "ModelEntry",
    "_generic_image_body",
    "_generic_video_submit",
    "get_by_logical_id",
    "list_enabled",
    "merge_defaults_into_params",
    "to_model_info",
]
