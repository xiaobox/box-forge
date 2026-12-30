"""项目标签字典 service：CRUD + 唯一校验 + usage_count + 图标存储 + 审计。

详见 接口约定 §3.4。
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.infra.object_storage import ObjectStorage
from app.models import Generation, Project, User
from app.services.audit_service import write_audit

ProjectStatusFilter = Literal["all", "active", "disabled"]

DEFAULT_PROJECT_ID = uuid.UUID("3dca7e5f-dcc6-4431-8639-d16bdb710539")
DEFAULT_PROJECT_NAME = "默认项目"


@dataclass(frozen=True)
class ProjectRow:
    id: uuid.UUID
    name: str
    color: str | None
    status: str
    icon_storage_key: str | None
    usage_count: int
    is_default: bool
    created_at: datetime
    updated_at: datetime


def _normalize(name: str) -> str:
    return name.strip().lower()


async def ensure_default_project(session: AsyncSession) -> uuid.UUID:
    """幂等保证全局默认项目存在，返回其 id（mirror collection get_or_create_default）。

    生产/本地由 alembic 0019 seed；本函数是运行期安全网 + pytest（create_all 不跑
    migration）的兜底。不 commit —— 由调用方所在事务提交。
    """
    existing = await session.scalar(select(Project.id).where(Project.is_default.is_(True)))
    if existing is not None:
        return existing
    await session.execute(
        pg_insert(Project)
        .values(
            id=DEFAULT_PROJECT_ID,
            name=DEFAULT_PROJECT_NAME,
            name_normalized=_normalize(DEFAULT_PROJECT_NAME),
            color="iris",
            status="active",
            is_default=True,
        )
        # index_where 必须与 uq_projects_is_default 部分唯一索引谓词逐字一致
        # （PG 要求 ON CONFLICT 谓词匹配目标部分唯一索引，对齐 collection_service 范式）
        .on_conflict_do_nothing(index_elements=["is_default"], index_where=text("is_default"))
    )
    return DEFAULT_PROJECT_ID


async def resolve_active_or_default(
    session: AsyncSession, project_id: uuid.UUID | None
) -> uuid.UUID:
    """项目归属落地：缺失 / 不存在 / 已停用的项目 → 静默落到默认项目，永不返回 None
    （spec 2026-06-17）。生成与复制画布共用；不 commit，由调用方所在事务提交。"""
    if project_id is not None:
        status = await session.scalar(select(Project.status).where(Project.id == project_id))
        if status == "active":
            return project_id
    return await ensure_default_project(session)


_MAX_ICON_BYTES = 2 * 1024 * 1024
# (magic-byte, ext, content_type)；WEBP 需额外校验偏移 8 处 "WEBP"
_ICON_PNG = (b"\x89PNG\r\n\x1a\n", "png", "image/png")
_ICON_JPEG = (b"\xff\xd8\xff", "jpg", "image/jpeg")


class ProjectService:
    def __init__(self, *, session: AsyncSession, storage: ObjectStorage | None = None) -> None:
        self._session = session
        self._storage = storage

    async def list_projects(
        self, *, search: str | None, status: ProjectStatusFilter
    ) -> list[ProjectRow]:
        usage = (
            select(Generation.project_id, func.count(Generation.id).label("uc"))
            .where(Generation.project_id.is_not(None), Generation.deleted_at.is_(None))
            .group_by(Generation.project_id)
            .subquery()
        )
        stmt = (
            select(
                Project.id,
                Project.name,
                Project.color,
                Project.status,
                Project.is_default,
                Project.icon_storage_key,
                Project.created_at,
                Project.updated_at,
                func.coalesce(usage.c.uc, 0).label("usage_count"),
            )
            .join(usage, usage.c.project_id == Project.id, isouter=True)
            .order_by(Project.created_at.desc())
        )
        if search:
            stmt = stmt.where(Project.name.ilike(f"%{search}%"))
        if status != "all":
            stmt = stmt.where(Project.status == status)
        rows = (await self._session.execute(stmt)).all()
        return [
            ProjectRow(
                id=r.id,
                name=r.name,
                color=r.color,
                status=r.status,
                icon_storage_key=r.icon_storage_key,
                usage_count=r.usage_count,
                is_default=r.is_default,
                created_at=r.created_at,
                updated_at=r.updated_at,
            )
            for r in rows
        ]

    async def _get(self, project_id: uuid.UUID) -> Project:
        p = await self._session.scalar(select(Project).where(Project.id == project_id))
        if p is None:
            raise LookupError(f"project {project_id} not found")
        return p

    async def _assert_name_free(
        self, normalized: str, *, exclude_id: uuid.UUID | None = None
    ) -> None:
        stmt = select(Project.id).where(Project.name_normalized == normalized)
        if exclude_id is not None:
            stmt = stmt.where(Project.id != exclude_id)
        if await self._session.scalar(stmt) is not None:
            raise ValueError("已有同名项目")

    async def _usage_count(self, project_id: uuid.UUID) -> int:
        return (
            await self._session.scalar(
                select(func.count(Generation.id)).where(
                    Generation.project_id == project_id, Generation.deleted_at.is_(None)
                )
            )
            or 0
        )

    async def create_project(
        self,
        *,
        actor: User,
        name: str,
        color: str | None,
        icon_storage_key: str | None = None,
    ) -> Project:
        clean = name.strip()
        normalized = _normalize(clean)
        await self._assert_name_free(normalized)
        p = Project(
            name=clean,
            name_normalized=normalized,
            color=color,
            icon_storage_key=icon_storage_key,
            status="active",
            created_by=actor.id,
            updated_by=actor.id,
        )
        self._session.add(p)
        await self._session.flush()
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="project.create",
            target_type="project",
            target_id=str(p.id),
            after={"name": clean, "color": color, "status": "active"},
        )
        await self._session.commit()
        await self._session.refresh(p)
        return p

    async def update_project(
        self,
        *,
        actor: User,
        project_id: uuid.UUID,
        name: str | None = None,
        color: str | None = None,
        status: str | None = None,
        icon_storage_key: str | None = None,
    ) -> Project:
        p = await self._get(project_id)
        if p.is_default and status == "disabled":
            raise ValueError("默认项目不可停用")
        before = {
            "name": p.name,
            "color": p.color,
            "status": p.status,
            "icon_storage_key": p.icon_storage_key,
        }
        old_icon_key = p.icon_storage_key
        if name is not None:
            clean = name.strip()
            normalized = _normalize(clean)
            await self._assert_name_free(normalized, exclude_id=p.id)
            p.name = clean
            p.name_normalized = normalized
        if color is not None:
            p.color = color
        if status is not None:
            p.status = status
        if icon_storage_key is not None:
            p.icon_storage_key = icon_storage_key
        p.updated_by = actor.id
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="project.update",
            target_type="project",
            target_id=str(p.id),
            before=before,
            after={
                "name": p.name,
                "color": p.color,
                "status": p.status,
                "icon_storage_key": p.icon_storage_key,
            },
        )
        await self._session.commit()
        await self._session.refresh(p)
        if (
            icon_storage_key is not None
            and old_icon_key is not None
            and old_icon_key != icon_storage_key
            and self._storage is not None
        ):
            await self._best_effort_delete_icon(old_icon_key)
        return p

    async def delete_project(self, *, actor: User, project_id: uuid.UUID) -> None:
        p = await self._get(project_id)
        if p.is_default:
            raise ValueError("默认项目不可删除")
        if await self._usage_count(p.id) > 0:
            raise ValueError("该项目已被作品引用，无法删除，请改为停用")
        icon_key = p.icon_storage_key
        before = {"name": p.name, "color": p.color, "status": p.status}
        await write_audit(
            self._session,
            actor_user_id=actor.id,
            action="project.delete",
            target_type="project",
            target_id=str(p.id),
            before=before,
        )
        await self._session.delete(p)
        await self._session.commit()
        if icon_key is not None and self._storage is not None:
            await self._best_effort_delete_icon(icon_key)

    async def _best_effort_delete_icon(self, key: str) -> None:
        from app.observability.logging import get_logger

        try:
            assert self._storage is not None
            await self._storage.delete_object(key)
        except Exception as exc:
            get_logger("box.project_service").warning(
                "project_icon_delete_failed", key=key, error=str(exc)
            )

    async def validate_and_store_icon(self, data: bytes) -> str:
        """magic-byte 嗅探真实类型（不信扩展名）→ 仅 PNG/JPEG/WEBP → 存储 → 返回 key。"""
        assert self._storage is not None, "icon upload requires storage"
        if not data:
            raise ValueError("图标内容为空")
        if len(data) > _MAX_ICON_BYTES:
            raise ValueError("图标需小于 2MB")
        ext: str | None = None
        content_type: str | None = None
        if data.startswith(_ICON_PNG[0]):
            ext, content_type = _ICON_PNG[1], _ICON_PNG[2]
        elif data.startswith(_ICON_JPEG[0]):
            ext, content_type = _ICON_JPEG[1], _ICON_JPEG[2]
        elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            ext, content_type = "webp", "image/webp"
        if ext is None or content_type is None:
            raise ValueError("仅支持 PNG / JPEG / WEBP 图片")
        key = f"projects/icons/{uuid.uuid4()}.{ext}"
        await self._storage.put_object_bytes(key, data, content_type)
        return key

    async def get_icon_key(self, project_id: uuid.UUID) -> str:
        """只查 icon_storage_key,不下载字节；无图标 / 不存在 → LookupError（路由转
        404）。direct 模式 302 重定向用（spec 2026-07-07 Task 15）——避免为了拿
        content-type 而白白下载一次完整字节。"""
        p = await self._session.scalar(
            select(Project.icon_storage_key).where(Project.id == project_id)
        )
        if p is None:
            raise LookupError(f"project {project_id} not found")
        if p == "":
            raise LookupError(f"project {project_id} has no icon")
        return p

    async def read_icon(self, project_id: uuid.UUID) -> tuple[bytes, str]:
        """读图标 bytes + content_type；无图标 / 不存在 → LookupError（路由转 404）。"""
        assert self._storage is not None, "icon read requires storage"
        key = await self.get_icon_key(project_id)
        ext = key.rsplit(".", 1)[-1].lower()
        ct = {
            "png": "image/png",
            "jpg": "image/jpeg",
            "jpeg": "image/jpeg",
            "webp": "image/webp",
        }.get(ext, "application/octet-stream")
        body = await self._storage.get_object_bytes(key)
        return body, ct
