"""GET /api/v1/models —— 列出当前 enabled 的 model_id + UI 元数据。"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_db_session, require_scope
from app.models import User
from app.schemas.meta import ModelAvailabilityOut, ModelInfoOut
from app.services.model_visibility import build_enabled_models, visible_models
from app.settings import Settings, get_settings

router = APIRouter(prefix="/models", tags=["models"])


@router.get("/availability", response_model=ModelAvailabilityOut)
async def get_model_availability(
    _user: User = Depends(require_scope("models:read")),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    """平台级可用模型集——**不做 F7 团队权限过滤**（spec 2026-07-23 §4.2）。

    前端判定语义：model_id ∉ platform_model_ids → 平台已下架，禁用「做同款/再次生成」；
    在集合里但不在 /models（F7 关了）→ 不禁用，维持 reconcileReuse fallback。
    纯进程内查表，零 DB / 零网络。
    """
    return {"platform_model_ids": [m["model_id"] for m in build_enabled_models(settings)]}


@router.get("", response_model=list[ModelInfoOut])
async def list_models(
    user: User = Depends(require_scope("models:read")),
    settings: Settings = Depends(get_settings),
    session: AsyncSession = Depends(get_db_session),
) -> list[dict[str, Any]]:
    # F7 团队模型权限过滤（spec §5.5）
    return await visible_models(session, settings, user)
