from __future__ import annotations

from pydantic import BaseModel


class SpriteConfigOut(BaseModel):
    enabled: bool
    matting_enabled: bool
    max_upload_mb: int
    methods: list[str]


class SpriteInfo(BaseModel):
    bg: list[int]
    uniform: bool
    saturated_channel: int | None
    method_used: str
    matting_fallback: bool
    size: list[int]
    count: int
    elapsed_ms: int
    run_id: str


class SpriteItem(BaseModel):
    index: int
    name: str
    bbox: list[int]
    w: int
    h: int
    area: int
    url: str


class SpriteExtractOut(BaseModel):
    info: SpriteInfo
    preview_url: str
    source_url: str
    sprites: list[SpriteItem]
