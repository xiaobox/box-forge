"""收藏路由：PUT/DELETE/ids/feed。"""

from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_db_session, get_object_storage, get_settings_dep, require_browser_user
from app.infra.object_storage import ObjectStorage
from app.models import User
from app.schemas.favorite import (
    FavoriteBatchMoveIn,
    FavoriteBatchMoveOut,
    FavoriteFeedOut,
    FavoriteIdsOut,
    FavoriteMoveIn,
    FavoriteMutationOut,
    FavoriteRef,
)
from app.services.favorite_service import (
    FavoriteService,
    decode_favorite_cursor,
    encode_favorite_cursor,
)
from app.settings import Settings

router = APIRouter(prefix="/favorites", tags=["favorites"])


@router.put("/{asset_id}", response_model=FavoriteMutationOut)
async def add_favorite(
    asset_id: uuid.UUID,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
) -> FavoriteMutationOut:
    service = FavoriteService(session=session)
    try:
        coll_id = await service.favorite(user_id=user.id, asset_id=asset_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    count = await service.favorite_count(asset_id=asset_id)
    return FavoriteMutationOut(favorited=True, favorite_count=count, collection_id=coll_id)


@router.delete("/{asset_id}", response_model=FavoriteMutationOut)
async def remove_favorite(
    asset_id: uuid.UUID,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
) -> FavoriteMutationOut:
    service = FavoriteService(session=session)
    await service.unfavorite(user_id=user.id, asset_id=asset_id)
    count = await service.favorite_count(asset_id=asset_id)
    return FavoriteMutationOut(favorited=False, favorite_count=count, collection_id=None)


@router.get("/ids", response_model=FavoriteIdsOut)
async def list_favorite_ids(
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
) -> FavoriteIdsOut:
    service = FavoriteService(session=session)
    refs = await service.list_favorites_with_collection(user_id=user.id)
    return FavoriteIdsOut(items=[FavoriteRef(asset_id=a, collection_id=c) for a, c in refs])


@router.get("/feed", response_model=FavoriteFeedOut)
async def favorites_feed(
    cursor: str | None = Query(None, max_length=128),
    limit: int = Query(24, ge=1, le=48),
    kind: Literal["image", "video", "digital_human"] | None = Query(None),
    collection_id: uuid.UUID | None = Query(None),
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> FavoriteFeedOut:
    parsed = None
    if cursor is not None:
        try:
            parsed = decode_favorite_cursor(cursor)
        except ValueError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    service = FavoriteService(
        session=session, storage=storage, current_user_id=user.id, settings=settings
    )
    items, next_cursor = await service.feed(
        user_id=user.id, kind=kind, collection_id=collection_id, cursor=parsed, limit=limit
    )
    return FavoriteFeedOut(
        items=items,
        next_cursor=encode_favorite_cursor(next_cursor) if next_cursor else None,
    )


@router.post("/batch_move", response_model=FavoriteBatchMoveOut)
async def batch_move_favorites(
    payload: FavoriteBatchMoveIn,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
) -> FavoriteBatchMoveOut:
    service = FavoriteService(session=session)
    try:
        n = await service.batch_move(
            user_id=user.id, asset_ids=payload.asset_ids, collection_id=payload.collection_id
        )
    except PermissionError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    return FavoriteBatchMoveOut(moved_count=n)


@router.patch("/{asset_id}", status_code=status.HTTP_204_NO_CONTENT)
async def move_favorite(
    asset_id: uuid.UUID,
    payload: FavoriteMoveIn,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    service = FavoriteService(session=session)
    try:
        await service.move(user_id=user.id, asset_id=asset_id, collection_id=payload.collection_id)
    except PermissionError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
