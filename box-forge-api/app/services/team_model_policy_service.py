from __future__ import annotations

import uuid
from collections.abc import Iterable, Mapping, Sequence
from typing import TYPE_CHECKING, Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.model_policy import TeamModelPolicy
from app.schemas.model_policy import (
    ModelPolicyOut,
    ModelPolicyUpdate,
    PolicyTreeModel,
    PolicyTreeOut,
)
from app.services import audit_service

if TYPE_CHECKING:
    from app.models import User


DEFAULT_NEW_MODEL_FLAGS: dict[str, bool] = {"audio": False}


def normalize_default_new_models(flags: Mapping[str, Any] | None) -> dict[str, Any]:
    """Return policy flags with capability-specific platform defaults applied.

    Historical image/video/digital_human capabilities stay fail-open for existing teams.
    The TTS module is different: ordinary members should not get audio generation until
    an admin explicitly enables it for their secondary team.
    """

    normalized: dict[str, Any] = dict(DEFAULT_NEW_MODEL_FLAGS)
    normalized.update(dict(flags or {}))
    return normalized


def is_model_available(
    capability: str,
    logical_id: str,
    *,
    default_new_models: dict[str, Any],
    disabled_model_ids: Iterable[str],
) -> bool:
    """三级 AND（spec §3.1）：类型未关 且 模型未被显式禁用。
    厂商级开关是 UI 批量语法糖，存储层不单独存——派生时无需厂商维度。
    """
    flags = normalize_default_new_models(default_new_models)
    if flags.get(capability) is False:  # opt-out：仅 False 视为整类关
        return False
    return logical_id not in set(disabled_model_ids)


def apply_policy(
    models: Sequence[dict[str, Any]],
    *,
    default_new_models: dict[str, Any],
    disabled_model_ids: Iterable[str],
) -> list[dict[str, Any]]:
    disabled = set(disabled_model_ids)
    return [
        m
        for m in models
        if is_model_available(
            m["capability"],
            m["model_id"],
            default_new_models=default_new_models,
            disabled_model_ids=disabled,
        )
    ]


class TeamModelPolicyService:
    """二级团队模型权限策略的 DB 层：读 / 整份覆盖写 + 审计（spec §5.5 / ADR-8）。"""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def _get_row(self, secondary_team_id: uuid.UUID) -> TeamModelPolicy | None:
        return (
            await self.session.execute(
                select(TeamModelPolicy).where(
                    TeamModelPolicy.secondary_team_id == secondary_team_id
                )
            )
        ).scalar_one_or_none()

    async def get_policy(self, secondary_team_id: uuid.UUID) -> ModelPolicyOut:
        """无策略行返回平台缺省策略；audio 缺省关闭，其余能力沿用 fail-open。"""
        row = await self._get_row(secondary_team_id)
        if row is None:
            return ModelPolicyOut(
                secondary_team_id=str(secondary_team_id),
                default_new_models=normalize_default_new_models(None),
            )
        return ModelPolicyOut(
            secondary_team_id=str(secondary_team_id),
            default_new_models=normalize_default_new_models(row.default_new_models),
            disabled_model_ids=list(row.disabled_model_ids),
        )

    async def upsert_policy(
        self,
        secondary_team_id: uuid.UUID,
        payload: ModelPolicyUpdate,
        *,
        actor: User,
    ) -> ModelPolicyOut:
        """整份覆盖（每团队至多一行），同事务追加一条审计行。"""
        row = await self._get_row(secondary_team_id)
        before: dict[str, Any] | None
        if row is None:
            before = None
            row = TeamModelPolicy(secondary_team_id=secondary_team_id)
            self.session.add(row)
        else:
            before = {
                "default_new_models": dict(row.default_new_models),
                "disabled_model_ids": list(row.disabled_model_ids),
            }
        next_default_new_models = normalize_default_new_models(payload.default_new_models)
        row.default_new_models = next_default_new_models
        row.disabled_model_ids = list(payload.disabled_model_ids)
        row.updated_by = actor.id
        after = {
            "default_new_models": dict(next_default_new_models),
            "disabled_model_ids": list(payload.disabled_model_ids),
        }
        await audit_service.write_audit(
            self.session,
            actor_user_id=actor.id,
            action="team.model_policy.update",
            target_type="team_secondary",
            target_id=str(secondary_team_id),
            before=before,
            after=after,
        )
        await self.session.commit()
        return ModelPolicyOut(
            secondary_team_id=str(secondary_team_id),
            default_new_models=after["default_new_models"],
            disabled_model_ids=after["disabled_model_ids"],
        )

    async def get_policy_tree(
        self,
        secondary_team_id: uuid.UUID,
        all_models: Sequence[dict[str, Any]],
    ) -> PolicyTreeOut:
        """全 enabled 模型 + 当前团队策略下的可用态，供前端三级树渲染。"""
        policy = await self.get_policy(secondary_team_id)
        disabled = set(policy.disabled_model_ids)
        models = [
            PolicyTreeModel(
                model_id=m["model_id"],
                display_name=m["display_name"],
                vendor=m["vendor"],
                capability=m["capability"],
                available=is_model_available(
                    m["capability"],
                    m["model_id"],
                    default_new_models=policy.default_new_models,
                    disabled_model_ids=disabled,
                ),
            )
            for m in all_models
        ]
        return PolicyTreeOut(
            secondary_team_id=str(secondary_team_id),
            default_new_models=policy.default_new_models,
            models=models,
        )
