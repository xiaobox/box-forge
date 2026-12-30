"""收藏夹 Pydantic schema。"""

from __future__ import annotations

import uuid

from pydantic import BaseModel, Field


class CollectionOut(BaseModel):
    id: uuid.UUID
    name: str
    is_default: bool
    item_count: int


class CollectionListOut(BaseModel):
    items: list[CollectionOut]


class CollectionCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=50)


class CollectionRenameIn(BaseModel):
    name: str = Field(min_length=1, max_length=50)
