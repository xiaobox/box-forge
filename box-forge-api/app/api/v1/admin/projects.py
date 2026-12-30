"""项目标签字典管理路由（全部 system_admin 守卫）。

详见 接口约定 §3.2。
"""

from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_db_session, get_object_storage, require_system_admin
from app.infra.object_storage import ObjectStorage
from app.models import User
from app.schemas.project import (
    ProjectCreate,
    ProjectIconUploadOut,
    ProjectOut,
    ProjectUpdate,
)
from app.services.project_service import ProjectRow, ProjectService

router = APIRouter(prefix="/projects", tags=["admin-projects"])


def _to_out(row: ProjectRow) -> ProjectOut:
    # 图标 URL 指向公开端点：管理卡片用 <img src> 加载，img 不带 Bearer header，
    # 不能走 admin 的鉴权图标路由（会 401 → broken image）。字节由公开端点提供，
    # 无新增暴露（项目图标本就按 UUID 公开，对齐 asset thumb/card）。
    icon_url = f"/api/v1/projects/{row.id}/icon" if row.icon_storage_key else None
    return ProjectOut(
        id=row.id,
        name=row.name,
        color=row.color,
        status=row.status,
        is_default=row.is_default,
        usage_count=row.usage_count,
        icon_url=icon_url,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


@router.get("", response_model=list[ProjectOut])
async def list_projects(
    search: str | None = Query(None, max_length=64),
    status_filter: Literal["all", "active", "disabled"] = Query("all", alias="status"),
    _admin: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
) -> list[ProjectOut]:
    rows = await ProjectService(session=session).list_projects(search=search, status=status_filter)
    return [_to_out(r) for r in rows]


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
async def create_project(
    payload: ProjectCreate,
    admin: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
) -> ProjectOut:
    svc = ProjectService(session=session, storage=storage)
    try:
        p = await svc.create_project(
            actor=admin,
            name=payload.name,
            color=payload.color,
            icon_storage_key=payload.icon_storage_key,
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return _to_out(
        ProjectRow(
            id=p.id,
            name=p.name,
            color=p.color,
            status=p.status,
            icon_storage_key=p.icon_storage_key,
            usage_count=0,
            is_default=p.is_default,
            created_at=p.created_at,
            updated_at=p.updated_at,
        )
    )


@router.post("/icon", response_model=ProjectIconUploadOut)
async def upload_icon(
    file: UploadFile = File(...),
    _admin: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
) -> ProjectIconUploadOut:
    data = await file.read()
    try:
        key = await ProjectService(session=session, storage=storage).validate_and_store_icon(data)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return ProjectIconUploadOut(icon_storage_key=key)


@router.patch("/{project_id}", response_model=ProjectOut)
async def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdate,
    admin: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
) -> ProjectOut:
    svc = ProjectService(session=session, storage=storage)
    try:
        await svc.update_project(
            actor=admin,
            project_id=project_id,
            name=payload.name,
            color=payload.color,
            status=payload.status,
            icon_storage_key=payload.icon_storage_key,
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    rows = await svc.list_projects(search=None, status="all")
    row = next((r for r in rows if r.id == project_id), None)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    return _to_out(row)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project(
    project_id: uuid.UUID,
    admin: User = Depends(require_system_admin),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
) -> Response:
    svc = ProjectService(session=session, storage=storage)
    try:
        await svc.delete_project(actor=admin, project_id=project_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
