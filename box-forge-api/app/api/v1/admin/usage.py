"""admin/usage 路由（F8，仓库首个 /api/v1/admin/* 子树）。

- GET /usage/stats?dimension=project|team|user：当前可见范围的 summary + 维度明细。
- GET /usage/users/{user_id}/works：管理员看任意成员作品（team_admin 限本团队）。
- GET /usage/members?q=：范围内成员（第 4 批；团队管理员只列在职，系统管理员含已停用）

权限：require_team_admin 守卫 + service 内按角色加范围过滤
（system_admin scope=None 全局；team_admin scope=managed_primary_team_id）。
越权 / 不存在用户都返 404（防 id 探测）。详见 spec §4.5 / §7。
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import (
    get_db_session,
    get_object_storage,
    get_redis_client,
    get_settings_dep,
    require_team_admin,
)
from app.infra.object_storage import ObjectStorage
from app.models import User
from app.providers.base import GenerationKind
from app.schemas.admin_usage import Dimension, UsageMembersOut, UsageStatsOut, UserWorksOut
from app.services.asset_service import AssetService
from app.services.usage_service import UsageService
from app.settings import Settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/usage", tags=["admin-usage"])

USAGE_STATS_CACHE_TTL = 60


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _scope(user: User) -> uuid.UUID | None:
    """system_admin 不加范围（全公司）；team_admin 限本一级团队。

    team_admin 必有 managed_primary_team_id（org 不变式在写路径强制）。这里对
    缺失做纵深防御：直接 403，而非返回 None——否则 None 会被 get_stats 当成
    「全局」从而泄漏全公司数据。即 None scope 只可能来自 system_admin。
    """
    if user.role == "system_admin":
        return None
    if user.managed_primary_team_id is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="team admin without a managed team")
    return user.managed_primary_team_id


@router.get("/stats", response_model=UsageStatsOut)
async def usage_stats(
    dimension: Dimension = "project",
    user: User = Depends(require_team_admin),
    session: AsyncSession = Depends(get_db_session),
    redis: Any = Depends(get_redis_client),
) -> UsageStatsOut:
    scope = _scope(user)
    cache_key = f"admin:usage:stats:{dimension}:{scope or 'global'}"
    if redis is not None:
        try:
            cached = await redis.get(cache_key)
        except Exception as exc:
            cached = None
            logger.debug("usage stats cache get failed, falling back to live: %s", exc)
        if cached is not None:
            return UsageStatsOut.model_validate_json(cached)

    stats = await UsageService(session).get_stats(
        dimension=dimension,
        scope_primary_team_id=scope,
        now=_utcnow(),
    )
    out = UsageStatsOut.model_validate(stats)

    if redis is not None:
        try:
            await redis.setex(cache_key, USAGE_STATS_CACHE_TTL, out.model_dump_json())
        except Exception as exc:
            logger.debug("usage stats cache setex failed: %s", exc)

    return out


@router.get("/members", response_model=UsageMembersOut)
async def usage_members(
    q: str | None = Query(None),
    user: User = Depends(require_team_admin),
    session: AsyncSession = Depends(get_db_session),
) -> UsageMembersOut:
    """用户作品页切换器的范围内成员（含零产出、按当前团队；团队管理员只列在职，
    系统管理员含已停用；spec §10.4，推翻 F8 ADR-7）。"""
    items = await UsageService(session).list_members(scope_primary_team_id=_scope(user), q=q)
    return UsageMembersOut.model_validate({"items": items})


@router.get("/users/{user_id}/works", response_model=UserWorksOut)
async def user_works(
    user_id: uuid.UUID,
    user: User = Depends(require_team_admin),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
    kind: list[GenerationKind] | None = Query(None, description="可重复传，多值 OR"),
    project_id: list[uuid.UUID] | None = Query(None, description="可重复传，多值 OR"),
    since: datetime | None = Query(None, description="date 下界: created_at >= since"),
    before: datetime | None = Query(None, description="keyset cursor: created_at < before"),
    before_id: uuid.UUID | None = Query(None, description="(created_at, id) 二元 keyset tiebreak"),
    limit: int = Query(30, ge=1, le=100),
) -> UserWorksOut:
    asset_service = AssetService(session=session, settings=settings, storage=storage)
    try:
        result = await UsageService(session).get_user_works(
            target_user_id=user_id,
            scope_primary_team_id=_scope(user),
            kinds=kind,
            project_ids=project_id,
            since=since,
            before=before,
            before_id=before_id,
            limit=limit,
            asset_service=asset_service,
            viewer=user,
        )
    except (LookupError, PermissionError) as exc:
        # 越权与不存在都 404，不区分（防探测）。
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="user not found") from exc
    return UserWorksOut.model_validate(result)
