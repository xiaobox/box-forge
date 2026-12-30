"""阶跃星辰 Stepfun 系（step1x-edit）。

走 OpenAI-compat 单图 edit body（_common._image_edit_single_body）；
strength 控制改图程度，steps 控制推理次数。
"""

from __future__ import annotations

from app.providers.ucloud._common import ImageSlot, ModelEntry, _image_edit_single_body

ENTRY_STEP1X_EDIT = ModelEntry(
    logical_id="stepfun-ai/step1x-edit",
    backend_model_id="stepfun-ai/step1x-edit",
    kind="text_to_image",
    display_name="阶跃 step1x-edit",
    description=(
        "阶跃星辰单图编辑。可调改图强度（保留原图 ↔ 完全重绘）+ 采样步数；适合局部修改 / 风格化。"
    ),
    supported_params={
        # 文档实测：step1x-edit 不支持 size 参数；改图程度由 strength 控制
        "n": [1, 2, 3, 4],
        "strength": [0.5, 0.7, 0.8, 0.9, 1.0],
        "steps": [10, 20, 30, 50],
        "guidance_scale": [1.5, 2.5, 5.0, 7.0],
    },
    # doc default strength=0.8 / steps=20 / guidance_scale=2.5
    default_params={"strength": 0.8, "steps": 20, "guidance_scale": 2.5},
    image_body_builder=_image_edit_single_body,
    image_input_slots=(
        ImageSlot(
            key="image",
            label="参考图",
            required=True,
            description="要编辑的原图；必传一张。",
        ),
    ),
    supports_seed=True,
)
