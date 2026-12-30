"""收藏 ORM。对齐 接口约定 §3。

收藏是多对多（一张 asset 可被多人收藏，一人收藏多张），故独立关联表，
不在 assets 表加列。user_id=收藏动作的人，asset_id=被收藏的 asset。
"""

from __future__ import annotations

import uuid

from sqlalchemy import ForeignKey, Index, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, new_uuid


class Favorite(Base, TimestampMixin):
    __tablename__ = "favorites"
    __table_args__ = (
        # 同一用户对同一 asset 只一行（幂等去重）
        UniqueConstraint("user_id", "asset_id", name="uq_favorites_user_asset"),
        # 收藏页 keyset 翻页：按 user 拉自己的收藏，created_at 倒序
        Index("ix_favorites_user_created", "user_id", "created_at"),
        # 被收藏次数 COUNT(*) WHERE asset_id=X；复合 unique 的 asset_id 是第二列
        # 对按 asset_id 聚合无效，必须单建
        Index("ix_favorites_asset", "asset_id"),
        # 按收藏夹拉收藏：列出某夹下的所有收藏
        Index("ix_favorites_collection", "collection_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=new_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    # asset 物删时级联（当前只软删，行恒在；CASCADE 是防未来物删留孤儿的兜底）
    asset_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("assets.id", ondelete="CASCADE"), nullable=False
    )
    # 所在收藏夹（星标落默认夹，懒创建）
    collection_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("collections.id"), nullable=False
    )
    # created_at 由 TimestampMixin 提供（收藏时间）
