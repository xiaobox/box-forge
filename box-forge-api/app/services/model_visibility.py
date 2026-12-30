"""平台可用模型全集与「当前用户能用的」过滤（/api/v1/models 与画布模型目录共用一份）。"""

from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from app.providers import ucloud_models
from app.providers.kling.models import kling_to_model_info, list_kling_models
from app.providers.openai_compatible import compatible_models
from app.services.team_model_policy_service import TeamModelPolicyService, apply_policy
from app.settings import Settings

_POLICY_BYPASS_ROLES = ("system_admin", "team_admin")


def build_enabled_models(settings: Settings) -> list[dict[str, Any]]:
    """按 settings 装配平台 enabled 模型全集（含开发用 mock），未过 F7。

    visible_models 在此基础上做 F7 团队权限过滤；admin 统计/全集消费方直接用本函数。
    """
    out: list[dict[str, Any]] = []
    if settings.mock_provider_enabled:
        out.append(
            {
                "model_id": "mock/image",
                "kind": "text_to_image",
                "provider_name": "mock",
                "vendor": "mock",
                "capability": "image",
                "display_name": "Mock Image (dev)",
                "description": "本地示例图片，不调用外部模型",
                "supported_params": {"n": [1, 2, 4]},
                "default_params": {},
                "image_input_slots": [],
                "video_input_slots": [],
                "supports_negative_prompt": False,
                "supports_multi_shot": False,
                "supports_seed": False,
                "prompt_max_length": 4000,
                "negative_prompt_max_length": 4000,
            }
        )
    if settings.mock_video_provider_enabled:
        out.append(
            {
                "model_id": "mock/video",
                "kind": "text_to_video",
                "provider_name": "mock_video",
                "vendor": "mock",
                "capability": "video",
                "display_name": "Mock Video (dev)",
                "description": "本地示例短片，不调用外部模型",
                "supported_params": {},
                "default_params": {},
                "image_input_slots": [],
                "video_input_slots": [],
                "supports_negative_prompt": False,
                "supports_multi_shot": False,
                "supports_seed": False,
                "prompt_max_length": 4000,
                "negative_prompt_max_length": 4000,
            }
        )
    if settings.mock_text_provider_enabled:
        out.append(
            {
                "model_id": "mock/text",
                "kind": "text_generation",
                "provider_name": "mock_text",
                "vendor": "mock",
                "capability": "text",
                "display_name": "Mock Text (dev)",
                "description": "返回一段固定文字；提示词含「[模拟失败]」时失败，dev 期演示用",
                "supported_params": {},
                "default_params": {},
                "image_input_slots": [],
                "video_input_slots": [],
                "supports_negative_prompt": False,
                "supports_multi_shot": False,
                "supports_seed": False,
                "prompt_max_length": 4000,
                "negative_prompt_max_length": 4000,
            }
        )
    out.extend(build_policy_models(settings))
    return out


def build_policy_models(settings: Settings) -> list[dict[str, Any]]:
    """可配置团队权限的模型全集，开发用 mock 不参与。"""
    out: list[dict[str, Any]] = []
    if settings.ucloud_enabled:
        out.extend(ucloud_models.to_model_info(e) for e in ucloud_models.list_enabled())
    if settings.kling_enabled:
        out.extend(kling_to_model_info(m) for m in list_kling_models())
    out.extend(model.to_model_info() for model in compatible_models(settings))
    return out


async def visible_models(
    session: AsyncSession, settings: Settings, user: User
) -> list[dict[str, Any]]:
    """F7 团队模型权限过滤后的可用模型：两类管理员全集（ADR-4），没有二级团队空集（ADR-3）。"""
    out = build_enabled_models(settings)
    if user.role in _POLICY_BYPASS_ROLES:
        return out
    if user.secondary_team_id is None:
        return []
    policy = await TeamModelPolicyService(session).get_policy(user.secondary_team_id)
    return apply_policy(
        out,
        default_new_models=policy.default_new_models,
        disabled_model_ids=policy.disabled_model_ids,
    )
