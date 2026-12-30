"""提示词风格库 service。对齐 接口约定 §4/§7。"""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Project, PromptTemplate, User
from app.schemas.prompt_template import (
    PromptTemplateCreate,
    PromptTemplateOut,
    PromptTemplateUpdate,
    TemplateScope,
)
from app.services.audit_service import write_audit
from app.services.display_names import resolve_display_name


class PromptTemplateService:
    def __init__(self, *, session: AsyncSession) -> None:
        self._session = session

    async def _project_name(self, project_id: uuid.UUID | None) -> str | None:
        if project_id is None:
            return None
        name: str | None = await self._session.scalar(
            select(Project.name).where(Project.id == project_id)
        )
        return name

    async def _assert_project_active(self, project_id: uuid.UUID | None) -> None:
        if project_id is None:
            return
        status = await self._session.scalar(select(Project.status).where(Project.id == project_id))
        if status != "active":
            raise ValueError("项目不存在或已停用")

    def _to_out(
        self, t: PromptTemplate, *, owner: User, project_name: str | None, viewer: User
    ) -> PromptTemplateOut:
        is_mine = t.created_by == viewer.id
        can_delete = is_mine or viewer.role == "system_admin"
        return PromptTemplateOut(
            id=t.id,
            title=t.title,
            prompt=t.prompt,
            negative_prompt=t.negative_prompt,
            visibility=t.visibility,
            tags=list(t.tags),
            project_id=t.project_id,
            project_name=project_name,
            owner_name=resolve_display_name(owner.name, owner.en_name),
            owner_initials=owner.initials,
            is_mine=is_mine,
            can_delete=can_delete,
            created_at=t.created_at,
            updated_at=t.updated_at,
        )

    async def list_templates(
        self, *, scope: TemplateScope, viewer: User
    ) -> list[PromptTemplateOut]:
        stmt = (
            select(PromptTemplate, User, Project.name)
            .join(User, User.id == PromptTemplate.created_by)
            .join(Project, Project.id == PromptTemplate.project_id, isouter=True)
            .order_by(PromptTemplate.created_at.desc())
        )
        if scope == "public":
            stmt = stmt.where(PromptTemplate.visibility == "public")
        else:  # mine
            stmt = stmt.where(PromptTemplate.created_by == viewer.id)
        rows = (await self._session.execute(stmt)).all()
        return [
            self._to_out(t, owner=owner, project_name=pname, viewer=viewer)
            for (t, owner, pname) in rows
        ]

    async def _get_owned(self, template_id: uuid.UUID, *, actor: User) -> PromptTemplate:
        """取模板；非作者 → LookupError（防探测，路由翻 404）。"""
        t = await self._session.scalar(
            select(PromptTemplate).where(PromptTemplate.id == template_id)
        )
        if t is None or t.created_by != actor.id:
            raise LookupError("template not found")
        return t

    async def create(self, *, actor: User, data: PromptTemplateCreate) -> PromptTemplateOut:
        await self._assert_project_active(data.project_id)
        t = PromptTemplate(
            title=data.title.strip(),
            prompt=data.prompt,
            negative_prompt=data.negative_prompt,
            visibility=data.visibility,
            tags=data.tags,
            project_id=data.project_id,
            created_by=actor.id,
        )
        self._session.add(t)
        await self._session.flush()
        await self._session.commit()
        pname = await self._project_name(t.project_id)
        return self._to_out(t, owner=actor, project_name=pname, viewer=actor)

    async def update(
        self, *, actor: User, template_id: uuid.UUID, data: PromptTemplateUpdate
    ) -> PromptTemplateOut:
        t = await self._get_owned(template_id, actor=actor)
        if data.title is not None:
            t.title = data.title.strip()
        if data.prompt is not None:
            t.prompt = data.prompt
        if "negative_prompt" in data.model_fields_set:
            t.negative_prompt = data.negative_prompt
        if data.visibility is not None:
            t.visibility = data.visibility
        if data.tags is not None:
            t.tags = data.tags
        if data.clear_project:
            t.project_id = None
        elif data.project_id is not None:
            await self._assert_project_active(data.project_id)
            t.project_id = data.project_id
        await self._session.flush()
        await self._session.commit()
        pname = await self._project_name(t.project_id)
        return self._to_out(t, owner=actor, project_name=pname, viewer=actor)

    async def delete(self, *, actor: User, template_id: uuid.UUID) -> None:
        t = await self._session.scalar(
            select(PromptTemplate).where(PromptTemplate.id == template_id)
        )
        if t is None:
            raise LookupError("template not found")
        is_owner = t.created_by == actor.id
        is_admin = actor.role == "system_admin"
        can_delete = is_owner or (is_admin and t.visibility == "public")
        if not can_delete:
            raise LookupError("template not found")
        foreign_admin_delete = not is_owner and is_admin  # 到这里必是公开模板
        if foreign_admin_delete:
            await write_audit(
                self._session,
                actor_user_id=actor.id,
                action="prompt_template.delete",
                target_type="prompt_template",
                target_id=str(t.id),
                before={"title": t.title, "created_by": str(t.created_by)},
            )
        await self._session.delete(t)
        await self._session.commit()
