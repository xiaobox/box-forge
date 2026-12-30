"""内置示例模版的部署时写入（spec 2026-10-07 §6，计划 C59）。

API 启动后的一次性后台任务调用 run_builtin_examples_sync：读清单 → 缺的对象上传
（不占数据库连接）→ 一个事务里取建议锁、逐字段比对插入 / 覆盖 / 软删 → 提交后对被覆盖的
示例入队清理旧文件。幂等，双副本安全。
"""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import any_, select, text

from app.canvas.builtin_examples.ids import BUILTIN_SYNC_LOCK_KEY
from app.canvas.builtin_examples.manifest import (
    BuiltinAsset,
    BuiltinExample,
    Manifest,
    load_manifest,
    read_file,
)
from app.canvas.doc import DOC_SCHEMA_VERSION, count_flow_nodes
from app.canvas.sql_arrays import uuid_array
from app.canvas.template_copy import enqueue_template_cleanup
from app.canvas.template_publish import pick_cover, template_asset_key
from app.models import CanvasTemplate, CanvasTemplateAsset
from app.models.base import _utcnow
from app.observability.feishu_alerter import send_feishu_alert
from app.observability.logging import get_logger
from app.settings import Settings

logger = get_logger(__name__)

UPLOAD_CONCURRENCY = 4
UPLOAD_BUDGET_SECONDS = 120
RETRY_DELAYS: tuple[float, ...] = (30, 120, 600)  # 最多 4 次：首次 + 3 次退避
ALERT_TITLE = "画布内置示例没有写进来"
_DERIVED_TYPES = {"thumb": "image/jpeg", "card": "image/webp"}


@dataclass
class SyncReport:
    inserted: int = 0
    updated: int = 0  # 含取消软删
    deleted: int = 0  # 软删
    unchanged: int = 0
    uploaded: int = 0
    changed_ids: list[uuid.UUID] = field(default_factory=list)


@dataclass(frozen=True)
class _Object:
    key: str
    path: str
    content_type: str
    asset_id: uuid.UUID


def _asset_key(example: BuiltinExample, asset: BuiltinAsset, part: str, path: str) -> str:
    return template_asset_key(example.template_id, asset.id, part, path)


def _asset_objects(example: BuiltinExample, asset: BuiltinAsset) -> list[_Object]:
    out: list[_Object] = []
    for part, ref in (("original", asset.original), ("thumb", asset.thumb), ("card", asset.card)):
        if ref is not None:
            out.append(
                _Object(
                    key=_asset_key(example, asset, part, ref.path),
                    path=ref.path,
                    content_type=asset.mime_type if part == "original" else _DERIVED_TYPES[part],
                    asset_id=asset.id,
                )
            )
    return out


def _objects(example: BuiltinExample) -> list[_Object]:
    return [obj for asset in example.assets for obj in _asset_objects(example, asset)]


def desired_fields(example: BuiltinExample) -> dict[str, Any]:
    cover_id, cover_media = pick_cover(example.snapshot, example.examples)
    return {
        "title": example.title,
        "snapshot": example.snapshot,
        "examples": example.examples,
        "schema_version": DOC_SCHEMA_VERSION,
        "cover_asset_id": uuid.UUID(cover_id) if cover_id else None,
        "cover_media": cover_media,
        "node_count": count_flow_nodes(example.snapshot),  # 不计便签（C64，与编辑器打磨批同一函数）
        "builtin_order": example.order,
        "owner_user_id": None,
        "source_canvas_id": None,
        "created_by": None,
        "last_edited_by": None,
        "deleted_at": None,
    }


async def _upload_missing(
    storage: Any,
    manifest: Manifest,
    objects: Iterable[_Object],
    known_asset_ids: set[uuid.UUID],
) -> int:
    """文件行已在且对象也在的跳过，其余读包内文件上传；返回上传个数。"""
    semaphore = asyncio.Semaphore(UPLOAD_CONCURRENCY)

    async def _one(obj: _Object) -> int:
        async with semaphore:
            if obj.asset_id in known_asset_ids and await storage.head_object(obj.key):
                return 0
            data = await asyncio.to_thread(read_file, manifest, obj.path)
            await storage.put_object_bytes(obj.key, data, obj.content_type)
            return 1

    async def _all() -> int:
        tasks = [asyncio.create_task(_one(obj)) for obj in objects]
        try:
            return sum(await asyncio.gather(*tasks))
        except BaseException:
            # 一个失败（或超出预算被取消）就取消其余，免得与下一轮重试的上传重叠
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            raise

    return await asyncio.wait_for(_all(), UPLOAD_BUDGET_SECONDS)


def _asset_row(example: BuiltinExample, asset: BuiltinAsset, now: datetime) -> CanvasTemplateAsset:
    thumb, card = asset.thumb, asset.card
    return CanvasTemplateAsset(
        id=asset.id,
        template_id=example.template_id,
        media=asset.media,
        mime_type=asset.mime_type,
        size_bytes=asset.original.size,
        width=asset.width,
        height=asset.height,
        duration_seconds=asset.duration_seconds,
        storage_key=_asset_key(example, asset, "original", asset.original.path),
        thumbnail_storage_key=_asset_key(example, asset, "thumb", thumb.path) if thumb else None,
        card_preview_storage_key=_asset_key(example, asset, "card", card.path) if card else None,
        name=asset.name,
        text_excerpt=asset.text_excerpt,
        source_asset_id=None,
        created_at=now,
    )


async def _known_asset_ids(session_factory: Any, template_ids: list[uuid.UUID]) -> set[uuid.UUID]:
    async with session_factory() as session:
        rows = await session.scalars(
            select(CanvasTemplateAsset.id).where(
                CanvasTemplateAsset.template_id == any_(uuid_array(template_ids))
            )
        )
        return set(rows)


async def sync_builtin_examples(
    session_factory: Any, storage: Any, manifest: Manifest, *, arq_pool: Any | None
) -> SyncReport:
    report = SyncReport()
    template_ids = [example.template_id for example in manifest.examples]

    # ① 读现状（短会话）
    known_asset_ids = await _known_asset_ids(session_factory, template_ids)

    # ② 补对象（不占数据库连接）
    all_objects = [obj for example in manifest.examples for obj in _objects(example)]
    report.uploaded = await _upload_missing(storage, manifest, all_objects, known_asset_ids)

    # ③ 一个事务：建议锁下比对插入 / 覆盖 / 软删
    recheck: list[_Object] = []
    async with session_factory() as session:
        await session.execute(
            text("SELECT pg_advisory_xact_lock(:key)"), {"key": BUILTIN_SYNC_LOCK_KEY}
        )
        rows = await session.scalars(
            select(CanvasTemplate)
            .where(CanvasTemplate.builtin_key.is_not(None))
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        existing = {row.builtin_key: row for row in rows if row.builtin_key}
        existing_assets = set(
            await session.scalars(
                select(CanvasTemplateAsset.id).where(
                    CanvasTemplateAsset.template_id == any_(uuid_array(template_ids))
                )
            )
        )
        now = _utcnow()

        for example in manifest.examples:
            desired = desired_fields(example)
            row = existing.get(example.key)
            if row is None:
                session.add(
                    CanvasTemplate(
                        id=example.template_id,
                        builtin_key=example.key,
                        version=1,
                        last_published_at=None,
                        created_at=now,
                        updated_at=now,
                        **desired,
                    )
                )
                await session.flush()
                report.inserted += 1
            elif row.id != example.template_id:
                raise RuntimeError(
                    f"内置示例 {example.key} 的模版 id {row.id} 与推导值 "
                    f"{example.template_id} 不一致"
                )
            elif any(getattr(row, name) != value for name, value in desired.items()):
                for name, value in desired.items():
                    setattr(row, name, value)
                row.version += 1
                row.updated_at = now
                report.updated += 1
                report.changed_ids.append(row.id)
            else:
                report.unchanged += 1

            for asset in example.assets:
                if asset.id in existing_assets:
                    continue
                session.add(_asset_row(example, asset, now))
                if asset.id in known_asset_ids:
                    # 第 ② 步时行还在、可能跳过了上传，拿锁前被清理任务连行带对象删掉了
                    recheck.extend(_asset_objects(example, asset))

        manifest_keys = {example.key for example in manifest.examples}
        for key, row in existing.items():
            if key not in manifest_keys and row.deleted_at is None:
                row.deleted_at = now
                report.deleted += 1

        await session.commit()

    # 锁后补回的文件行：对象没了就再传一次。仍剩一个极窄窗口：清理任务先提交删行、提交后才删
    # 对象，若我方在它提交后补回行、这里的 HEAD 又落在它删对象之前，会留下「行在、对象不在」；
    # 下次启动时行已知、HEAD 为假，会重传自愈。
    if recheck:
        report.uploaded += await _upload_missing(
            storage, manifest, recheck, {obj.asset_id for obj in recheck}
        )

    # ④ 提交后入队清理被覆盖示例的旧文件
    if arq_pool is not None:
        for template_id in report.changed_ids:
            await enqueue_template_cleanup(arq_pool, template_id)
    return report


async def run_builtin_examples_sync(
    session_factory: Any,
    storage: Any,
    arq_pool: Any | None,
    settings: Settings,
    *,
    retry_delays: Sequence[float] = RETRY_DELAYS,
) -> SyncReport | None:
    """lifespan 用：读清单 + 写入，有限次退避重试。读清单失败（校验不过或读不出，属包内数据 /
    代码问题）不重试、直接告警；写入失败中间几次只记 warning，最后一次失败才记 error 并发一次 P2；
    取消原样抛出。"""
    try:
        manifest = await asyncio.to_thread(load_manifest)
    except Exception as exc:
        # ManifestInvalid 或读包内文件时的其他错误：都是包内数据 / 代码问题，重试救不回来
        logger.error("canvas_builtin_examples_manifest_invalid", error=repr(exc))
        await send_feishu_alert(
            level="P2",
            title=ALERT_TITLE,
            body=f"API 启动后读取内置示例失败（示例数据本身有问题，不会重试）。\n{exc!r}",
            settings=settings,
        )
        return None

    attempts = len(retry_delays) + 1
    for attempt in range(1, attempts + 1):
        try:
            report = await sync_builtin_examples(
                session_factory, storage, manifest, arq_pool=arq_pool
            )
        except Exception as exc:  # CancelledError 不是 Exception，原样抛出
            if attempt == attempts:
                logger.error(
                    "canvas_builtin_examples_sync_failed", attempt=attempt, error=repr(exc)
                )
                await send_feishu_alert(
                    level="P2",
                    title=ALERT_TITLE,
                    body=(
                        f"API 启动后写入内置示例失败（已重试 {len(retry_delays)} 次），"
                        f"下次启动会再试。\n{exc!r}"
                    ),
                    settings=settings,
                )
                return None
            delay = retry_delays[attempt - 1]
            logger.warning(
                "canvas_builtin_examples_sync_retry", attempt=attempt, delay=delay, error=repr(exc)
            )
            await asyncio.sleep(delay)
            continue
        logger.info(
            "canvas_builtin_examples_synced",
            inserted=report.inserted,
            updated=report.updated,
            deleted=report.deleted,
            unchanged=report.unchanged,
            uploaded=report.uploaded,
            attempt=attempt,
        )
        return report
    return None
