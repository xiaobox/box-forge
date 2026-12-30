"""收藏夹 service。详见 接口约定 §6。"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import delete as _del
from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Asset, Collection, Favorite

DEFAULT_COLLECTION_NAME = "默认收藏夹"
MAX_COLLECTIONS_PER_USER = 50


@dataclass(frozen=True)
class CollectionRow:
    id: uuid.UUID
    name: str
    is_default: bool
    item_count: int


class CollectionService:
    def __init__(self, *, session: AsyncSession) -> None:
        self._session = session

    async def get_or_create_default(self, *, user_id: uuid.UUID) -> Collection:
        """返回用户默认夹，没有则建（懒创建，幂等，并发安全）。"""
        existing = await self._session.scalar(
            select(Collection).where(Collection.user_id == user_id, Collection.is_default.is_(True))
        )
        if existing is not None:
            return existing
        await self._session.execute(
            pg_insert(Collection)
            .values(user_id=user_id, name=DEFAULT_COLLECTION_NAME, is_default=True)
            # index_where 必须与 ix_collections_one_default 的部分索引谓词逐字一致
            # （PG 要求 ON CONFLICT 谓词与目标部分唯一索引定义匹配，否则报无匹配约束）
            .on_conflict_do_nothing(index_elements=["user_id"], index_where=text("is_default"))
        )
        await self._session.commit()
        default = await self._session.scalar(
            select(Collection).where(Collection.user_id == user_id, Collection.is_default.is_(True))
        )
        assert default is not None
        return default

    async def _owned(self, *, user_id: uuid.UUID, collection_id: uuid.UUID) -> Collection:
        c = await self._session.scalar(
            select(Collection).where(Collection.id == collection_id, Collection.user_id == user_id)
        )
        if c is None:
            raise LookupError(f"collection {collection_id} not found")
        return c

    async def list_with_counts(self, *, user_id: uuid.UUID) -> list[CollectionRow]:
        await self.get_or_create_default(user_id=user_id)
        cnt = (
            select(Favorite.collection_id, func.count().label("c"))
            .join(Asset, Asset.id == Favorite.asset_id)
            .where(Asset.deleted_at.is_(None))
            .group_by(Favorite.collection_id)
            .subquery()
        )
        rows = (
            await self._session.execute(
                select(
                    Collection.id,
                    Collection.name,
                    Collection.is_default,
                    func.coalesce(cnt.c.c, 0).label("item_count"),
                )
                .join(cnt, cnt.c.collection_id == Collection.id, isouter=True)
                .where(Collection.user_id == user_id)
                .order_by(Collection.is_default.desc(), Collection.created_at.asc())
            )
        ).all()
        return [
            CollectionRow(id=r.id, name=r.name, is_default=r.is_default, item_count=r.item_count)
            for r in rows
        ]

    async def create(self, *, user_id: uuid.UUID, name: str) -> Collection:
        name = name.strip()
        if not name or len(name) > 50:
            raise ValueError("夹名需 1–50 字")
        count = await self._session.scalar(
            select(func.count()).select_from(Collection).where(Collection.user_id == user_id)
        )
        if (count or 0) >= MAX_COLLECTIONS_PER_USER:
            raise ValueError(f"收藏夹最多 {MAX_COLLECTIONS_PER_USER} 个")
        dup = await self._session.scalar(
            select(Collection.id).where(Collection.user_id == user_id, Collection.name == name)
        )
        if dup is not None:
            raise ValueError(f"已有同名收藏夹「{name}」")
        c = Collection(user_id=user_id, name=name, is_default=False)
        self._session.add(c)
        await self._session.commit()
        await self._session.refresh(c)
        return c

    async def rename(self, *, user_id: uuid.UUID, collection_id: uuid.UUID, name: str) -> None:
        c = await self._owned(user_id=user_id, collection_id=collection_id)
        if c.is_default:
            raise PermissionError("默认收藏夹不可改名")
        name = name.strip()
        if not name or len(name) > 50:
            raise ValueError("夹名需 1–50 字")
        dup = await self._session.scalar(
            select(Collection.id).where(
                Collection.user_id == user_id,
                Collection.name == name,
                Collection.id != collection_id,
            )
        )
        if dup is not None:
            raise ValueError(f"已有同名收藏夹「{name}」")
        c.name = name
        await self._session.commit()

    async def delete(self, *, user_id: uuid.UUID, collection_id: uuid.UUID) -> None:
        c = await self._owned(user_id=user_id, collection_id=collection_id)
        if c.is_default:
            raise PermissionError("默认收藏夹不可删除")
        n = await self._session.scalar(
            select(func.count())
            .select_from(Favorite)
            .join(Asset, Asset.id == Favorite.asset_id)
            .where(Favorite.collection_id == collection_id)
            .where(Asset.deleted_at.is_(None))
        )
        if (n or 0) > 0:
            raise ValueError("收藏夹非空，请先移走作品")
        await self._session.execute(_del(Favorite).where(Favorite.collection_id == collection_id))
        await self._session.execute(_del(Collection).where(Collection.id == collection_id))
        await self._session.commit()
