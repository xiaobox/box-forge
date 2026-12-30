"""面向所有登录用户的项目只读端点（生成页项目上下文 / 发现页 / 作品页筛选共享）。

非 admin 子树。详见 接口约定 §4.1。
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_current_user, get_db_session, get_object_storage, get_settings_dep
from app.infra.object_storage import ObjectStorage
from app.models import User
from app.schemas.project import ActiveProjectOut
from app.services.asset_card import derived_media_url
from app.services.project_service import ProjectService
from app.settings import Settings

router = APIRouter(prefix="/projects", tags=["projects"])

_ICON_CACHE_HEADERS = {"Cache-Control": "public, max-age=31536000, immutable"}
# direct 模式 302 重定向的缓存头，比图标本身的 1 年 immutable 短——重定向目标
# URL（presign / public-read）本身会变，缓存太久会命中过期跳转（对齐 assets.py
# thumb/card 的 _DIRECT_REDIRECT_CACHE_HEADERS）。
_DIRECT_REDIRECT_CACHE_HEADERS = {"Cache-Control": "public, max-age=600"}


@router.get("", response_model=list[ActiveProjectOut])
async def list_active_projects(
    _user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> list[ActiveProjectOut]:
    rows = await ProjectService(session=session).list_projects(search=None, status="active")
    rows_sorted = sorted(rows, key=lambda r: (not r.is_default, r.name.lower()))
    return [
        ActiveProjectOut(
            id=r.id,
            name=r.name,
            color=r.color,
            status=r.status,
            is_default=r.is_default,
            icon_url=f"/api/v1/projects/{r.id}/icon" if r.icon_storage_key else None,
        )
        for r in rows_sorted
    ]


@router.get(
    "/{project_id}/icon",
    responses={
        200: {"content": {"image/*": {}}, "description": "Project icon bytes"},
        404: {"description": "Project not found or no icon"},
    },
    response_class=Response,
)
async def get_project_icon(
    project_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> Response:
    # 公开无鉴权（对齐 asset thumb/card）：前端用 <img src> 加载，img 不带 Bearer。
    # 项目图标非敏感，UUIDv4 不可枚举 + read_icon/get_icon_key 缺失即 404 兜底。
    svc = ProjectService(session=session, storage=storage)

    if settings.media_direct_urls:
        # direct 模式：字节不再经 Python/EIP，302 到浏览器可直连的 URL——顺带
        # 解决未缩尺寸图标响应（可达 564KB）挤占 EIP 带宽的问题。
        try:
            icon_key = await svc.get_icon_key(project_id)
        except LookupError as exc:
            raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
        url = await derived_media_url(
            storage, key=icon_key, api_path=f"/api/v1/projects/{project_id}/icon"
        )
        return RedirectResponse(
            url, status_code=status.HTTP_302_FOUND, headers=_DIRECT_REDIRECT_CACHE_HEADERS
        )

    try:
        body, content_type = await svc.read_icon(project_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    return Response(
        content=body,
        media_type=content_type,
        headers={**_ICON_CACHE_HEADERS, "ETag": f'"projecticon-{project_id.hex}-{len(body)}"'},
    )
