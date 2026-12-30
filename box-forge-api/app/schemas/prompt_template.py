"""提示词风格库 Pydantic schema。对齐 接口约定 §4."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.generation import GENERATION_PROMPT_TRANSPORT_MAX

Visibility = Literal["public", "private"]
TemplateScope = Literal["public", "mine"]

# 提示词库不绑定具体模型，允许保存平台最大传输合同；真正生成时仍按所选模型的
# PromptPolicy 收口。PostgreSQL 列为 Text，无需 schema migration。
_PROMPT_MAX = GENERATION_PROMPT_TRANSPORT_MAX
_MAX_TAGS = 8


def _clean_tags(tags: list[str]) -> list[str]:
    seen: list[str] = []
    for t in tags:
        v = t.strip()
        if v and v not in seen:
            seen.append(v)
    return seen


class PromptTemplateCreate(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    prompt: str = Field(min_length=1, max_length=_PROMPT_MAX)
    negative_prompt: str | None = Field(default=None, max_length=_PROMPT_MAX)
    visibility: Visibility
    tags: list[str] = Field(default_factory=list, max_length=_MAX_TAGS)
    project_id: uuid.UUID | None = None

    @field_validator("tags")
    @classmethod
    def _norm_tags(cls, v: list[str]) -> list[str]:
        cleaned = _clean_tags(v)
        for t in cleaned:
            if len(t) > 20:
                raise ValueError("标签过长")
        return cleaned


class PromptTemplateUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=80)
    prompt: str | None = Field(default=None, min_length=1, max_length=_PROMPT_MAX)
    negative_prompt: str | None = Field(default=None, max_length=_PROMPT_MAX)
    visibility: Visibility | None = None
    tags: list[str] | None = Field(default=None, max_length=_MAX_TAGS)
    project_id: uuid.UUID | None = None
    # 区分「不改 project_id」与「改成全部项目(null)」：用显式 sentinel
    clear_project: bool = False

    @field_validator("tags")
    @classmethod
    def _norm_tags(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return None
        cleaned = _clean_tags(v)
        for t in cleaned:
            if len(t) > 20:
                raise ValueError("标签过长")
        return cleaned


class PromptTemplateOut(BaseModel):
    id: uuid.UUID
    title: str
    prompt: str
    negative_prompt: str | None
    visibility: Visibility
    tags: list[str]
    project_id: uuid.UUID | None
    project_name: str | None
    owner_name: str
    owner_initials: str | None
    is_mine: bool
    can_delete: bool
    created_at: datetime
    updated_at: datetime
