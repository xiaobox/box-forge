"""收藏 service。详见 接口约定 §4。"""

from __future__ import annotations

import asyncio
import base64
import binascii
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, cast

from sqlalchemy import delete, func, select, tuple_
from sqlalchemy import update as _upd
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.infra.object_storage import ObjectStorage
from app.models import Asset, Collection, Favorite, Generation, User
from app.models.project import Project
from app.models.team import TeamPrimary, TeamSecondary
from app.schemas.asset import CanvasRefOut
from app.schemas.discover import DiscoverAuthor
from app.schemas.favorite import FavoriteItem
from app.services.asset_card import (
    build_attribution_fields,
    build_card_item_fields,
    resolve_project_icon_urls,
)
from app.services.canvas_ref import load_canvas_refs
from app.services.collection_service import CollectionService
from app.services.display_names import display_name_sql
from app.services.feed_visibility import generated_visible_where
from app.services.time_windows import generation_category_sql
from app.settings import Settings, get_settings


@dataclass(frozen=True)
class FavoriteCursor:
    """收藏页 keyset cursor: (Favorite.created_at, asset uuid)。倒序翻页。"""

    created_at: datetime
    asset_id: uuid.UUID


def encode_favorite_cursor(c: FavoriteCursor) -> str:
    raw = f"{c.created_at.isoformat()}|{c.asset_id}".encode("ascii")
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def decode_favorite_cursor(s: str) -> FavoriteCursor:
    """base64url 反解。失败一律抛 ValueError，由路由层转 422。"""
    pad = "=" * (-len(s) % 4)
    try:
        raw = base64.urlsafe_b64decode(s + pad).decode("ascii")
    except (binascii.Error, UnicodeDecodeError) as exc:
        raise ValueError(f"favorite cursor decode failed: {exc}") from exc
    ts_part, _, id_part = raw.partition("|")
    if not id_part:
        raise ValueError("favorite cursor missing separator")
    try:
        return FavoriteCursor(
            created_at=datetime.fromisoformat(ts_part), asset_id=uuid.UUID(id_part)
        )
    except ValueError as exc:
        raise ValueError(f"favorite cursor parse failed: {exc}") from exc


class FavoriteService:
    def __init__(
        self,
        *,
        session: AsyncSession,
        storage: ObjectStorage | None = None,
        current_user_id: uuid.UUID | None = None,
        settings: Settings | None = None,
    ) -> None:
        self._session = session
        self._storage = storage
        self._current_user_id = current_user_id
        self._settings = settings

    async def _assert_favoritable(self, asset_id: uuid.UUID) -> None:
        """目标 asset 必须存在、未软删、且是生成作品；否则 LookupError（路由层转 404）。

        收藏对象限 source='generated'（spec 2026-06-11 变更）：upload 参考图
        没有 generation，feed INNER JOIN generations 渲染不出来，而 ids/item_count
        计入 → 收藏夹「非空但界面无物可移、删不掉」死局；在入口处把三口径收敛。
        upload 与不存在同 404，防 asset_id 探测（口径同 wrong-owner 删除）。
        文本作品不可收藏（text spec §5.1），与不存在同 404。
        """
        exists = await self._session.scalar(
            select(Asset.id).where(
                Asset.id == asset_id,
                Asset.deleted_at.is_(None),
                Asset.source == "generated",
                Asset.kind != "text",
            )
        )
        if exists is None:
            raise LookupError(f"asset {asset_id} not favoritable")

    async def favorite(self, *, user_id: uuid.UUID, asset_id: uuid.UUID) -> uuid.UUID:
        """收藏到默认夹（懒建默认）。返回所在 collection_id。asset 不存在/已删 → LookupError。

        幂等：已收藏则保持原夹不变，返回原 collection_id。
        """
        await self._assert_favoritable(asset_id)
        default = await CollectionService(session=self._session).get_or_create_default(
            user_id=user_id
        )
        stmt = (
            pg_insert(Favorite)
            .values(user_id=user_id, asset_id=asset_id, collection_id=default.id)
            .on_conflict_do_nothing(constraint="uq_favorites_user_asset")
        )
        await self._session.execute(stmt)
        await self._session.commit()
        existing = await self._session.scalar(
            select(Favorite.collection_id).where(
                Favorite.user_id == user_id, Favorite.asset_id == asset_id
            )
        )
        assert existing is not None
        return existing

    async def unfavorite(self, *, user_id: uuid.UUID, asset_id: uuid.UUID) -> bool:
        """取消收藏。返回 True=删了，False=本就没有（幂等）。"""
        result = cast(
            CursorResult[tuple[()]],
            await self._session.execute(
                delete(Favorite).where(Favorite.user_id == user_id, Favorite.asset_id == asset_id)
            ),
        )
        await self._session.commit()
        return result.rowcount > 0

    async def list_favorites_with_collection(
        self, *, user_id: uuid.UUID
    ) -> list[tuple[uuid.UUID, uuid.UUID]]:
        """[(asset_id, collection_id)]（过滤已软删 asset）。"""
        result = await self._session.execute(
            select(Favorite.asset_id, Favorite.collection_id)
            .join(Asset, Asset.id == Favorite.asset_id)
            .where(Favorite.user_id == user_id, Asset.deleted_at.is_(None))
            .order_by(Favorite.created_at.desc())
        )
        return [(r.asset_id, r.collection_id) for r in result.all()]

    async def favorite_count(self, *, asset_id: uuid.UUID) -> int:
        """単个 asset 的被收藏次数（测试/弹层兜底用；feed 走批量子查询）。"""
        return (
            await self._session.scalar(
                select(func.count()).select_from(Favorite).where(Favorite.asset_id == asset_id)
            )
            or 0
        )

    async def feed(
        self,
        *,
        user_id: uuid.UUID,
        kind: str | None,
        collection_id: uuid.UUID | None = None,
        cursor: FavoriteCursor | None,
        limit: int,
    ) -> tuple[list[FavoriteItem], FavoriteCursor | None]:
        """收藏页瀑布流。按 (Favorite.created_at, asset_id) 倒序。

        可见性走 generated_visible_where 共享谓词（asset+generation 未软删 /
        source=generated / image|video），与发现页同口径，但不排除画布作品（D18）。
        """
        assert self._storage is not None, "feed requires storage"
        fav_count = (
            select(Favorite.asset_id, func.count().label("fc"))
            .group_by(Favorite.asset_id)
            .subquery()
        )
        category = generation_category_sql()
        stmt = (
            select(
                Asset.id,
                Asset.kind,
                Asset.width,
                Asset.height,
                Asset.duration_seconds,
                Asset.storage_key,
                Asset.thumbnail_storage_key,
                Asset.card_preview_storage_key,
                Asset.owner_user_id,
                Asset.created_at,
                Asset.generation_id,
                Asset.project_id,
                Asset.auto_tags,
                Asset.keywords,
                Asset.caption,
                # 团队归因走创作者当前团队(live)，与发现页一致；见 discover_service。
                User.primary_team_id.label("creator_primary_team_id"),
                User.secondary_team_id.label("creator_secondary_team_id"),
                Project.name.label("project_name"),
                Project.color.label("project_color"),
                Project.icon_storage_key.label("project_icon_storage_key"),
                TeamPrimary.name.label("team_name"),
                TeamPrimary.color.label("team_color"),
                TeamSecondary.name.label("secondary_team_name"),
                TeamSecondary.color.label("secondary_team_color"),
                Generation.prompt,
                Generation.model_id,
                Generation.params,
                Generation.output_asset_ids,
                display_name_sql().label("author_name"),
                User.avatar_url.label("author_avatar_url"),
                Favorite.created_at.label("favorited_at"),
                func.coalesce(fav_count.c.fc, 0).label("favorite_count"),
                category.label("category"),
            )
            .join(Asset, Asset.id == Favorite.asset_id)
            .join(Generation, Generation.id == Asset.generation_id)
            .join(User, User.id == Asset.owner_user_id)
            .join(fav_count, fav_count.c.asset_id == Asset.id, isouter=True)
            .outerjoin(Project, Project.id == Asset.project_id)
            .outerjoin(TeamPrimary, TeamPrimary.id == User.primary_team_id)
            .outerjoin(TeamSecondary, TeamSecondary.id == User.secondary_team_id)
            .where(Favorite.user_id == user_id, *generated_visible_where())
            .order_by(Favorite.created_at.desc(), Asset.id.desc())
            .limit(limit + 1)
        )
        if kind is not None:
            stmt = stmt.where(category == kind)
        if collection_id is not None:
            stmt = stmt.where(Favorite.collection_id == collection_id)
        if cursor is not None:
            stmt = stmt.where(
                tuple_(Favorite.created_at, Asset.id) < (cursor.created_at, cursor.asset_id)
            )

        rows = (await self._session.execute(stmt)).all()
        has_next = len(rows) > limit
        rows = rows[:limit]

        live_asset_ids = await self._load_live_asset_ids(rows)
        icon_memo = await resolve_project_icon_urls(rows, storage=self._storage)
        # 收藏页的查看者就是收藏的人：管理员收藏的他人画布作品同样能直达只读页（E8）
        viewer = await self._session.get(User, user_id)
        refs = await load_canvas_refs(
            self._session,
            viewer=viewer,
            generation_ids=[r.generation_id for r in rows],
            settings=(self._settings or get_settings()),
        )
        items: list[FavoriteItem] = list(
            await asyncio.gather(
                *[
                    self._row_to_favorite_item(
                        r,
                        live_asset_ids=live_asset_ids,
                        icon_url_memo=icon_memo,
                        canvas_ref=refs.get(r.generation_id),
                    )
                    for r in rows
                ]
            )
        )

        next_cursor = (
            FavoriteCursor(created_at=rows[-1].favorited_at, asset_id=rows[-1].id)
            if has_next and rows
            else None
        )
        return items, next_cursor

    async def _row_to_favorite_item(
        self,
        r: Any,
        *,
        live_asset_ids: set[uuid.UUID],
        icon_url_memo: dict[str, str] | None = None,
        canvas_ref: CanvasRefOut | None = None,
    ) -> FavoriteItem:
        """单行 keyset query 结果 → FavoriteItem。公共字段走 asset_card helper。"""
        assert self._storage is not None
        fields = await build_card_item_fields(
            r,
            storage=self._storage,
            current_user_id=self._current_user_id,
            live_asset_ids=live_asset_ids,
        )
        author = fields.pop("author")
        attribution = await build_attribution_fields(
            r, storage=self._storage, icon_url_memo=icon_url_memo
        )
        return FavoriteItem(
            **fields,
            author=DiscoverAuthor(**author),
            category=r.category,
            favorite_count=r.favorite_count,
            favorited_at=r.favorited_at,
            canvas_ref=canvas_ref,
            **attribution,
        )

    async def _assert_collection_owned(
        self, *, user_id: uuid.UUID, collection_id: uuid.UUID
    ) -> None:
        owned = await self._session.scalar(
            select(Collection.id).where(
                Collection.id == collection_id, Collection.user_id == user_id
            )
        )
        if owned is None:
            raise PermissionError(f"collection {collection_id} not owned by user")

    async def move(
        self, *, user_id: uuid.UUID, asset_id: uuid.UUID, collection_id: uuid.UUID
    ) -> None:
        """把已收藏的 asset 移到指定夹。未收藏 → LookupError；他人夹 → PermissionError。"""
        await self._assert_collection_owned(user_id=user_id, collection_id=collection_id)
        result = cast(
            CursorResult[tuple[()]],
            await self._session.execute(
                _upd(Favorite)
                .where(Favorite.user_id == user_id, Favorite.asset_id == asset_id)
                .values(collection_id=collection_id)
            ),
        )
        if result.rowcount == 0:
            raise LookupError(f"asset {asset_id} not favorited")
        await self._session.commit()

    async def batch_move(
        self, *, user_id: uuid.UUID, asset_ids: list[uuid.UUID], collection_id: uuid.UUID
    ) -> int:
        """批量移动，返回实际移动条数。单事务。"""
        await self._assert_collection_owned(user_id=user_id, collection_id=collection_id)
        result = cast(
            CursorResult[tuple[()]],
            await self._session.execute(
                _upd(Favorite)
                .where(Favorite.user_id == user_id, Favorite.asset_id.in_(asset_ids))
                .values(collection_id=collection_id)
            ),
        )
        await self._session.commit()
        return result.rowcount

    async def _load_live_asset_ids(self, rows: Sequence[Any]) -> set[uuid.UUID]:
        """整页 sibling 列表里仍未软删的 asset id，一次批量查询（mirror DiscoverService）。

        逐行单查是 N+1：limit 48 的收藏页单请求最多 48 条额外 SQL。
        """
        ordered_ids: list[uuid.UUID] = []
        seen: set[uuid.UUID] = set()
        for r in rows:
            for raw_id in r.output_asset_ids or []:
                asset_id = raw_id if isinstance(raw_id, uuid.UUID) else uuid.UUID(str(raw_id))
                if asset_id in seen:
                    continue
                seen.add(asset_id)
                ordered_ids.append(asset_id)

        if not ordered_ids:
            return set()

        res = await self._session.execute(
            select(Asset.id).where(Asset.id.in_(ordered_ids), Asset.deleted_at.is_(None))
        )
        return set(res.scalars().all())
