"""收藏夹路由：list / create / rename / delete。"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_db_session, require_browser_user
from app.models import User
from app.schemas.collection import (
    CollectionCreateIn,
    CollectionListOut,
    CollectionOut,
    CollectionRenameIn,
)
from app.services.collection_service import CollectionService

router = APIRouter(prefix="/collections", tags=["collections"])


@router.get("", response_model=CollectionListOut)
async def list_collections(
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
) -> CollectionListOut:
    rows = await CollectionService(session=session).list_with_counts(user_id=user.id)
    return CollectionListOut(
        items=[
            CollectionOut(id=r.id, name=r.name, is_default=r.is_default, item_count=r.item_count)
            for r in rows
        ]
    )


@router.post("", response_model=CollectionOut, status_code=status.HTTP_201_CREATED)
async def create_collection(
    payload: CollectionCreateIn,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
) -> CollectionOut:
    try:
        c = await CollectionService(session=session).create(user_id=user.id, name=payload.name)
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return CollectionOut(id=c.id, name=c.name, is_default=c.is_default, item_count=0)


@router.patch("/{collection_id}", status_code=status.HTTP_204_NO_CONTENT)
async def rename_collection(
    collection_id: uuid.UUID,
    payload: CollectionRenameIn,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    svc = CollectionService(session=session)
    try:
        await svc.rename(user_id=user.id, collection_id=collection_id, name=payload.name)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/{collection_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_collection(
    collection_id: uuid.UUID,
    user: User = Depends(require_browser_user),
    session: AsyncSession = Depends(get_db_session),
) -> Response:
    svc = CollectionService(session=session)
    try:
        await svc.delete(user_id=user.id, collection_id=collection_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND) from exc
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
