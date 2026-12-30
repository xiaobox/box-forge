"""admin 二级团队模型权限策略端点（F7，spec §5.7）。

守卫 `require_manage_secondary_team`（ADR-9 修订，JWT-only，不进 PAT scope 体系）：
team_admin 限管辖一级团队下二级团队（越权 403 / 目标不存在 404），system_admin 任意。
GET 读策略 + 派生三级树；PUT 整份覆盖写 + 审计（ADR-7 / ADR-8，审计在 service 层）。
"""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_db_session, require_manage_secondary_team, require_team_admin
from app.models import TeamSecondary, User
from app.schemas.model_policy import (
    ModelPolicyOut,
    ModelPolicyUpdate,
    PolicyTreeOut,
)
from app.services.model_visibility import build_policy_models
from app.services.team_model_policy_service import TeamModelPolicyService
from app.settings import Settings, get_settings

router = APIRouter(prefix="/model-policies", tags=["admin"])


def _enabled_catalog(settings: Settings) -> list[dict[str, Any]]:
    """全 enabled 模型目录（admin 三级树看全集，不受团队策略影响）。"""
    return build_policy_models(settings)


@router.get("/{secondary_team_id}", response_model=PolicyTreeOut)
async def get_model_policy_tree(
    secondary_team_id: uuid.UUID,
    _team: TeamSecondary = Depends(require_manage_secondary_team),
    settings: Settings = Depends(get_settings),
    session: AsyncSession = Depends(get_db_session),
) -> PolicyTreeOut:
    return await TeamModelPolicyService(session).get_policy_tree(
        secondary_team_id, _enabled_catalog(settings)
    )


@router.put("/{secondary_team_id}", response_model=ModelPolicyOut)
async def put_model_policy(
    secondary_team_id: uuid.UUID,
    payload: ModelPolicyUpdate,
    admin: User = Depends(require_team_admin),
    _team: TeamSecondary = Depends(require_manage_secondary_team),
    session: AsyncSession = Depends(get_db_session),
) -> ModelPolicyOut:
    return await TeamModelPolicyService(session).upsert_policy(
        secondary_team_id, payload, actor=admin
    )
