"""把模版的实际输入复制成使用者独立拥有的普通上传素材。"""

from __future__ import annotations

import re
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Any

from sqlalchemy import any_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.doc import snapshot_nodes
from app.canvas.rules import (
    ASSET_SOURCE_TYPES,
    GENERATE_TYPES,
    REF_LIST_KEYS,
    REF_SINGLE_KEYS,
    AssetFact,
)
from app.canvas.sql_arrays import uuid_array
from app.canvas.template_copy import CopyJob
from app.canvas.template_errors import TemplateBroken
from app.canvas.template_publish import input_asset_ids
from app.models import Asset, CanvasTemplateAsset


@dataclass(frozen=True)
class TemplateImport:
    mapping: dict[str, str]
    rows: list[Asset]
    jobs: list[CopyJob]
    source_ids: list[uuid.UUID]

    @property
    def facts(self) -> dict[str, AssetFact]:
        return {str(row.id): AssetFact(kind=row.kind, owned=True) for row in self.rows}


def _validate_input_shapes(snapshot: Mapping[str, Any]) -> None:
    # 不能让变换把畸形的必要素材悄悄清空，或将 edge+asset 混合引用洗成合法边引用。
    for node in snapshot_nodes(snapshot).values():
        if not isinstance(node, Mapping) or not isinstance(node.get("data"), Mapping):
            continue
        data = node["data"]
        if node.get("type") in ASSET_SOURCE_TYPES:
            raw = data.get("asset_id")
            if raw is not None and not isinstance(raw, str):
                raise TemplateBroken([(-1, "bad_ref")])
        elif node.get("type") in GENERATE_TYPES:
            refs = [data.get(key) for key in REF_SINGLE_KEYS]
            for key in REF_LIST_KEYS:
                if isinstance(data.get(key), list):
                    refs.extend(data[key])
            for ref in refs:
                if isinstance(ref, Mapping) and "asset" in ref:
                    if len(ref) != 1 or not isinstance(ref["asset"], str):
                        raise TemplateBroken([(-1, "bad_ref")])


async def plan_import(
    session: AsyncSession,
    *,
    template_id: uuid.UUID,
    snapshot: Mapping[str, Any],
    owner_id: uuid.UUID,
    project_id: uuid.UUID | None,
) -> TemplateImport:
    """只收集结构化输入；孤立 @ 标记和生成示例均不扩大公开输入范围。"""
    _validate_input_shapes(snapshot)
    wanted = input_asset_ids(snapshot)
    try:
        parsed = [uuid.UUID(raw) for raw in wanted]
    except ValueError as exc:
        raise TemplateBroken([(-1, "template_input_missing")]) from exc
    sources = (
        list(
            await session.scalars(
                select(CanvasTemplateAsset).where(
                    CanvasTemplateAsset.template_id == template_id,
                    CanvasTemplateAsset.id == any_(uuid_array(parsed)),
                )
            )
        )
        if parsed
        else []
    )
    by_id = {str(row.id): row for row in sources}
    if any(raw not in by_id for raw in wanted):
        raise TemplateBroken([(-1, "template_input_missing")])
    mapping: dict[str, str] = {}
    rows: list[Asset] = []
    jobs: list[CopyJob] = []
    for raw in wanted:
        source = by_id[raw]
        new_id = uuid.uuid4()
        base = f"uploads/{owner_id}/{new_id}"

        def key(part: str, original: str | None, base: str = base) -> str | None:
            if not original:
                return None
            suffix = PurePosixPath(original).suffix.lower()
            if re.fullmatch(r"\.[a-z0-9]{1,15}", suffix) is None:
                suffix = ""
            target = f"{base}/{part}{suffix}"
            jobs.append(CopyJob(original, target))
            return target

        original = key("original", source.storage_key)
        if original is None:
            raise TemplateBroken([(-1, "template_input_missing")])
        rows.append(
            Asset(
                id=new_id,
                owner_user_id=owner_id,
                project_id=project_id,
                kind=source.media,
                mime_type=source.mime_type,
                size_bytes=source.size_bytes,
                width=source.width,
                height=source.height,
                duration_seconds=source.duration_seconds,
                storage_key=original,
                thumbnail_storage_key=key("thumb", source.thumbnail_storage_key),
                card_preview_storage_key=key("card", source.card_preview_storage_key),
                source="upload",
                generation_id=None,
                extra_metadata={"excerpt": source.text_excerpt}
                if source.text_excerpt is not None
                else {},
            )
        )
        mapping[raw] = str(new_id)
    return TemplateImport(mapping, rows, jobs, parsed)


async def recheck_inputs(
    session: AsyncSession, template_id: uuid.UUID, imported: TemplateImport
) -> None:
    """复制完成后的短事务中复查归属与存在，防复制期间副本被清理。"""
    if not imported.source_ids:
        return
    found = set(
        await session.scalars(
            select(CanvasTemplateAsset.id).where(
                CanvasTemplateAsset.template_id == template_id,
                CanvasTemplateAsset.id == any_(uuid_array(imported.source_ids)),
            )
        )
    )
    if found != set(imported.source_ids):
        raise TemplateBroken([(-1, "template_input_missing")])
