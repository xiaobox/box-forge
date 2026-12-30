"""画布模块：画布文档、写入日志、运行批次与节点运行（接口约定 §3）。

画布文档只存用户写的内容；运行状态单独存 canvas_runs / canvas_node_runs（K-2）。
写入先落 canvas_ops 再推送，序号就是推送事件 id，断线按序号补放（§4.3）。
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CHAR,
    JSON,
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    literal_column,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, _utcnow, new_uuid

_JSONB = JSON().with_variant(JSONB, "postgresql")


class Canvas(Base, TimestampMixin):
    __tablename__ = "canvases"
    __table_args__ = (
        Index(
            "ix_canvases_owner_list",
            "owner_user_id",
            literal_column("pinned_at DESC NULLS LAST"),
            literal_column("updated_at DESC"),
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=new_uuid)
    owner_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(60), nullable=False)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True
    )
    snapshot: Mapped[dict[str, Any]] = mapped_column(_JSONB, nullable=False)
    seq: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    schema_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    pinned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 第 4 批：套用模版时写入、复制画布时照抄；与 canvas_templates.source_canvas_id 互相引用成环，
    # 这一侧 use_alter 拆环；SET NULL 让测试按表倒序清数据时不被卡住
    source_template_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(
            "canvas_templates.id",
            use_alter=True,
            name="fk_canvases_source_template_id",
            ondelete="SET NULL",
        ),
        nullable=True,
    )
    # 不挂 onupdate：只有内容 / 名称 / 项目变化由服务显式刷新，置顶不刷新
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CanvasOp(Base):
    __tablename__ = "canvas_ops"
    __table_args__ = (
        UniqueConstraint("canvas_id", "client_op_id", name="uq_canvas_ops_client_op"),
    )

    canvas_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("canvases.id", ondelete="CASCADE"), primary_key=True
    )
    seq: Mapped[int] = mapped_column(Integer, primary_key=True)
    origin: Mapped[str] = mapped_column(String(64), nullable=False)
    client_op_id: Mapped[str] = mapped_column(String(64), nullable=False)
    ops: Mapped[list[Any]] = mapped_column(_JSONB, nullable=False)
    result: Mapped[dict[str, Any]] = mapped_column(_JSONB, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )


class CanvasRun(Base, TimestampMixin):
    __tablename__ = "canvas_runs"
    __table_args__ = (
        Index(
            "uq_canvas_runs_active",
            "canvas_id",
            unique=True,
            postgresql_where=text("status IN ('running', 'stopping')"),
        ),
        Index("ix_canvas_runs_owner_status", "owner_user_id", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=new_uuid)
    canvas_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("canvases.id"), nullable=False
    )
    owner_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    trigger: Mapped[str] = mapped_column(String(8), nullable=False)
    target_node_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    doc_seq: Mapped[int] = mapped_column(Integer, nullable=False)
    doc_snapshot: Mapped[dict[str, Any]] = mapped_column(_JSONB, nullable=False)
    # 运行记录只是历史快照：项目被删后置空，运行时按 resolve_active_or_default 兜底
    # （主会话决定 B10）
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    plan: Mapped[list[Any]] = mapped_column(_JSONB, nullable=False, default=list)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CanvasNodeRun(Base, TimestampMixin):
    __tablename__ = "canvas_node_runs"
    __table_args__ = (
        UniqueConstraint("run_id", "node_id", name="uq_canvas_node_runs_run_node"),
        Index(
            "ix_canvas_node_runs_canvas_node_created",
            "canvas_id",
            "node_id",
            literal_column("created_at DESC"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=new_uuid)
    run_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("canvas_runs.id", ondelete="CASCADE"), nullable=False
    )
    canvas_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("canvases.id"), nullable=False
    )
    node_id: Mapped[str] = mapped_column(String(32), nullable=False)
    node_name: Mapped[str] = mapped_column(String(64), nullable=False)
    attempt: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    input_fingerprint: Mapped[str | None] = mapped_column(CHAR(64), nullable=True)
    resolved_request: Mapped[dict[str, Any] | None] = mapped_column(_JSONB, nullable=True)
    generation_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("generations.id"), nullable=True
    )
    reused_from_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("canvas_node_runs.id"), nullable=True
    )
    error_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    error_message: Mapped[str | None] = mapped_column(String(512), nullable=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CanvasTemplate(Base, TimestampMixin):
    """画布模版（第 4 批 spec §4.1）：一份独立快照 + 示例结果 + 版本号，只存当前版本。

    owner_user_id 为空 = 系统模版；快照里的素材 id 一律是本模版的示例文件 id
    （canvas_template_assets），不含作者的作品或素材 id。
    builtin_key 非空 = 内置示例：没有归属人 / 创建人 / 最后编辑人 / 源画布，按 builtin_order
    排序（迁移 0026 的两条检查约束钉住形状）。"""

    __tablename__ = "canvas_templates"
    __table_args__ = (
        Index(
            "ix_canvas_templates_list",
            "updated_at",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index(
            "ix_canvas_templates_owner_list",
            "owner_user_id",
            "updated_at",
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index("ix_canvas_templates_source_canvas", "source_canvas_id", "last_published_at"),
        Index(
            "uq_canvas_templates_builtin_key",
            "builtin_key",
            unique=True,
            postgresql_where=text("builtin_key IS NOT NULL"),
        ),
        CheckConstraint(
            "builtin_key IS NOT NULL OR (created_by IS NOT NULL AND last_edited_by IS NOT NULL)",
            name="ck_canvas_templates_editors",
        ),
        CheckConstraint(
            "builtin_key IS NULL OR (owner_user_id IS NULL AND source_canvas_id IS NULL "
            "AND builtin_order IS NOT NULL)",
            name="ck_canvas_templates_builtin_shape",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=new_uuid)
    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    last_edited_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(60), nullable=False)
    snapshot: Mapped[dict[str, Any]] = mapped_column(_JSONB, nullable=False)
    schema_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    examples: Mapped[dict[str, Any]] = mapped_column(_JSONB, nullable=False, default=dict)
    # 不设外键：两张新表不互指
    cover_asset_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    cover_media: Mapped[str | None] = mapped_column(String(8), nullable=True)
    node_count: Mapped[int] = mapped_column(Integer, nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    source_canvas_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("canvases.id", ondelete="SET NULL"), nullable=True
    )
    last_published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # 不挂 onupdate：发布 / 更新 / 编辑 / 重命名由服务显式刷新，删除不刷新
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    builtin_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
    builtin_order: Mapped[int | None] = mapped_column(Integer, nullable=True)


class CanvasTemplateAsset(Base, TimestampMixin):
    """模版的示例文件（第 4 批 spec §4.2）：发布时从作者的素材 / 作品复制成模版自己的对象，
    不进 assets 表（T-2）；source_asset_id 只用于同一模版再次发布时复用副本，不设外键。"""

    __tablename__ = "canvas_template_assets"
    __table_args__ = (
        UniqueConstraint("storage_key", name="uq_canvas_template_assets_storage_key"),
        Index("ix_canvas_template_assets_template", "template_id"),
        Index(
            "uq_canvas_template_assets_source",
            "template_id",
            "source_asset_id",
            unique=True,
            postgresql_where=text("source_asset_id IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=new_uuid)
    template_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("canvas_templates.id", ondelete="CASCADE"), nullable=False
    )
    media: Mapped[str] = mapped_column(String(8), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    duration_seconds: Mapped[float | None] = mapped_column(Numeric(10, 3), nullable=True)
    storage_key: Mapped[str] = mapped_column(String(512), nullable=False)
    thumbnail_storage_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    card_preview_storage_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    text_excerpt: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_asset_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
