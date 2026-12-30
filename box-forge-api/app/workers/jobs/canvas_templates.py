"""画布模版示例文件的清理（第 4 批 spec §5.7，计划 C38 / D37）。

- cleanup_canvas_template_assets：模版从源画布更新、（4b）编辑器保存之后入队；持模版行锁按当前
  快照与示例算引用集合，删掉不再引用的行，提交后删文件。与发布的提交互斥（同一把行锁）。幂等。
- sweep_canvas_template_orphans：每日一次，两步。先补删清理任务没跑成（入队失败、滚动发版期间旧
  worker 不认识任务名等）留下的不再引用的行与文件：对未删除的模版按上面同一套逻辑与行锁清理，只删
  超过一天的行。再按前缀列出文件，把发布失败没删干净、或上一步删不掉的文件里没有对应行、且超过一天
  的删除。删除模版只打标记，文件与行保留，不在这里删。
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select

from app.canvas.template_copy import discard_objects
from app.canvas.template_publish import TEMPLATE_KEY_PREFIX, referenced_template_asset_ids
from app.models import CanvasTemplate, CanvasTemplateAsset
from app.observability.logging import get_logger

logger = get_logger(__name__)

ORPHAN_MIN_AGE = timedelta(days=1)


async def _prune_template(
    ctx: dict[str, Any], tid: uuid.UUID, *, created_before: datetime | None = None
) -> tuple[int, int]:
    """持模版行锁删掉这个模版不再引用的示例文件行，提交后删文件；返回（删掉的行数，删不掉的文件数）。

    created_before 只给每日清理用：只删早于这个时间的行，与孤儿文件同一时间阈值。"""
    async with ctx["session_factory"]() as session:
        template = await session.scalar(
            select(CanvasTemplate).where(CanvasTemplate.id == tid).with_for_update()
        )
        if template is None or template.deleted_at is not None:
            await session.commit()
            return 0, 0
        keep = referenced_template_asset_ids(template.snapshot, template.examples)
        query = select(CanvasTemplateAsset).where(CanvasTemplateAsset.template_id == tid)
        if created_before is not None:
            query = query.where(CanvasTemplateAsset.created_at < created_before)
        rows = list(await session.scalars(query))
        doomed = [row for row in rows if str(row.id) not in keep]
        keys = [
            key
            for row in doomed
            for key in (row.storage_key, row.thumbnail_storage_key, row.card_preview_storage_key)
            if key
        ]
        for row in doomed:
            await session.delete(row)
        await session.commit()
    failed = await discard_objects(ctx["storage"], keys)
    return len(doomed), failed


async def cleanup_canvas_template_assets(ctx: dict[str, Any], template_id: str) -> dict[str, int]:
    deleted, failed = await _prune_template(ctx, uuid.UUID(template_id))
    logger.info(
        "cleanup_canvas_template_assets",
        template_id=template_id,
        deleted=deleted,
        discard_failed=failed,
    )
    return {"deleted": deleted}


async def _prune_stale_rows(ctx: dict[str, Any], cutoff: datetime) -> int:
    """补删「更新模版后清理任务没跑成」留下的行与文件：对未删除、有早于阈值的示例文件行的模版
    逐个按模版清理（同一把行锁、幂等）。"""
    async with ctx["session_factory"]() as session:
        template_ids = list(
            await session.scalars(
                select(CanvasTemplateAsset.template_id)
                .join(CanvasTemplate, CanvasTemplate.id == CanvasTemplateAsset.template_id)
                .where(
                    CanvasTemplate.deleted_at.is_(None),
                    CanvasTemplateAsset.created_at < cutoff,
                )
                .distinct()
            )
        )
    total = 0
    for tid in template_ids:
        deleted, _ = await _prune_template(ctx, tid, created_before=cutoff)
        total += deleted
    return total


async def sweep_canvas_template_orphans(ctx: dict[str, Any]) -> dict[str, int]:
    storage = ctx["storage"]
    cutoff = datetime.now(UTC) - ORPHAN_MIN_AGE
    # 先补删行：删不掉的文件此时已没有对应行，紧接着的孤儿扫描会一并处理
    rows_deleted = await _prune_stale_rows(ctx, cutoff)
    objects = await storage.list_objects(TEMPLATE_KEY_PREFIX)
    if not objects:
        logger.info("sweep_canvas_template_orphans", total=0, deleted=0, rows_deleted=rows_deleted)
        return {"total": 0, "deleted": 0, "rows_deleted": rows_deleted}
    async with ctx["session_factory"]() as session:
        rows = (
            await session.execute(
                select(
                    CanvasTemplateAsset.storage_key,
                    CanvasTemplateAsset.thumbnail_storage_key,
                    CanvasTemplateAsset.card_preview_storage_key,
                )
            )
        ).all()
    known = {key for row in rows for key in row if key}
    doomed: list[str] = []
    for key, modified in objects:
        stamp = modified if modified.tzinfo is not None else modified.replace(tzinfo=UTC)
        # 兜底：只删模版前缀下的对象，列举结果里混进别的键也不碰（作品原文件）
        if key.startswith(TEMPLATE_KEY_PREFIX) and key not in known and stamp < cutoff:
            doomed.append(key)
    failed = await discard_objects(storage, doomed)
    deleted = len(doomed) - failed
    logger.info(
        "sweep_canvas_template_orphans",
        total=len(objects),
        deleted=deleted,
        rows_deleted=rows_deleted,
    )
    return {"total": len(objects), "deleted": deleted, "rows_deleted": rows_deleted}
