"""提示词风格库路由（登录可用，非管理中心）。

详见 接口约定 §4。
"""

from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_current_user, get_db_session
from app.models import User
from app.schemas.prompt_template import (
    PromptTemplateCreate,
    PromptTemplateOut,
    PromptTemplateUpdate,
)
from app.services.prompt_template_service import PromptTemplateService

router = APIRouter(prefix="/prompt_templates", tags=["prompt-templates"])


@router.get("", response_model=list[PromptTemplateOut])
async def list_templates(
    scope: Literal["public", "mine"] = Query("public"),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> list[PromptTemplateOut]:
    return await PromptTemplateService(session=session).list_templates(scope=scope, viewer=user)


@router.post("", response_model=PromptTemplateOut, status_code=status.HTTP_201_CREATED)
async def create_template(
    payload: PromptTemplateCreate,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> PromptTemplateOut:
    try:
        return await PromptTemplateService(session=session).create(actor=user, data=payload)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@router.patch("/{template_id}", response_model=PromptTemplateOut)
async def update_template(
    template_id: uuid.UUID,
    payload: PromptTemplateUpdate,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> PromptTemplateOut:
    try:
        return await PromptTemplateService(session=session).update(
            actor=user, template_id=template_id, data=payload
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_template(
    template_id: uuid.UUID,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    try:
        await PromptTemplateService(session=session).delete(actor=user, template_id=template_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
