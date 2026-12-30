"""Controlled feature definitions with deployment configuration snapshots."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from fastapi import HTTPException

from app.settings import Settings


@dataclass(frozen=True)
class FeatureDefinition:
    key: str
    name: str
    description: str
    order: int
    available: bool
    open_to_all: bool
    default_roles: frozenset[Literal["system_admin"]]
    allow_managed_team: bool
    admin_content_roles: frozenset[str]


def list_features(settings: Settings) -> tuple[FeatureDefinition, ...]:
    return (
        FeatureDefinition(
            key="canvas",
            name="画布",
            description="自由连接素材与生成节点，创建和运行画布",
            order=0,
            available=settings.canvas_enabled,
            open_to_all=settings.canvas_open_to_all,
            default_roles=frozenset({"system_admin"}),
            allow_managed_team=True,
            admin_content_roles=frozenset({"system_admin", "team_admin"}),
        ),
    )


def require_feature(key: str, settings: Settings) -> FeatureDefinition:
    for feature in list_features(settings):
        if feature.key == key:
            return feature
    raise HTTPException(status_code=404, detail="功能不存在")
