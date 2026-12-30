"""发布模版时复制示例文件（第 4 批 spec §5.3 第 5 步 / §5.7，计划 C32 / C38 / D35–D37）。"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from app.canvas.template_errors import COPY_FAILED, TemplateCopyFailed
from app.canvas.template_material import SourceAsset
from app.canvas.template_publish import template_asset_key
from app.infra.object_storage import ObjectStorage

log = logging.getLogger(__name__)

# 实测前的取值（spec §14 / 计划 D36）：服务端复制并发上限、整次发布的复制预算（秒）
COPY_CONCURRENCY = 8
PUBLISH_COPY_BUDGET_SECONDS = 120
# 复制失败后删除已复制文件的时限（秒）：对象存储变慢正是复制失败的常见原因，删除不能再无限等；
# 超时没删完的交给每日孤儿清理（计划 D37）
DISCARD_BUDGET_SECONDS = 30


@dataclass(frozen=True)
class CopyJob:
    source_key: str
    target_key: str


@dataclass(frozen=True)
class NewTemplateAsset:
    id: uuid.UUID
    source: SourceAsset
    storage_key: str
    thumbnail_storage_key: str | None
    card_preview_storage_key: str | None


def plan_copies(
    template_id: uuid.UUID, wanted: Iterable[SourceAsset], reuse: Mapping[str, uuid.UUID]
) -> tuple[dict[str, str], list[NewTemplateAsset], list[CopyJob]]:
    """返回（作者素材 id → 示例文件 id，要新建的示例文件行，复制任务）。reuse 里有的直接复用
    本模版已有副本（再次发布只复制新增的，spec §14）；同一素材只复制一次；原文件、缩略图、卡片图
    有就一起复制。"""
    mapping: dict[str, str] = {}
    rows: list[NewTemplateAsset] = []
    jobs: list[CopyJob] = []
    for source in wanted:
        if source.id in mapping:
            continue
        reused = reuse.get(source.id)
        if reused is not None:
            mapping[source.id] = str(reused)
            continue
        new_id = uuid.uuid4()
        original = template_asset_key(template_id, new_id, "original", source.storage_key)
        jobs.append(CopyJob(source.storage_key, original))
        thumb: str | None = None
        if source.thumbnail_storage_key:
            thumb = template_asset_key(template_id, new_id, "thumb", source.thumbnail_storage_key)
            jobs.append(CopyJob(source.thumbnail_storage_key, thumb))
        card: str | None = None
        if source.card_preview_storage_key:
            card = template_asset_key(template_id, new_id, "card", source.card_preview_storage_key)
            jobs.append(CopyJob(source.card_preview_storage_key, card))
        rows.append(NewTemplateAsset(new_id, source, original, thumb, card))
        mapping[source.id] = str(new_id)
    return mapping, rows, jobs


async def discard_objects(storage: ObjectStorage, keys: Iterable[str]) -> int:
    """尽力删除（去重、跳过空键）；删不掉的只记日志，留给每日孤儿清理。返回失败个数。"""
    unique = list(dict.fromkeys(key for key in keys if key))
    if not unique:
        return 0
    gate = asyncio.Semaphore(COPY_CONCURRENCY)

    async def one(key: str) -> bool:
        async with gate:
            try:
                await storage.delete_object(key)
            except Exception as exc:  # 只接住这一段的存储错误；取消照常传播
                log.warning("canvas template object discard failed key=%s: %s", key, exc)
                return False
            return True

    outcomes = await asyncio.gather(*(one(key) for key in unique))
    return sum(1 for ok in outcomes if not ok)


async def discard_within_budget(storage: ObjectStorage, keys: Iterable[str]) -> None:
    """尽力删除，最多等 DISCARD_BUDGET_SECONDS 秒；超时没删完的交每日孤儿清理（计划 D37）。

    用在发布已经失败之后（复制失败、写库失败），删除不能拖住失败响应。"""
    pending = list(keys)
    try:
        async with asyncio.timeout(DISCARD_BUDGET_SECONDS):
            await discard_objects(storage, pending)
    except TimeoutError:
        log.warning(
            "canvas template discard gave up after %ss keys=%d; left for daily sweep",
            DISCARD_BUDGET_SECONDS,
            len(pending),
        )


async def copy_all(
    storage: ObjectStorage,
    jobs: Sequence[CopyJob],
    *,
    concurrency: int = COPY_CONCURRENCY,
    budget: float = PUBLISH_COPY_BUDGET_SECONDS,
) -> None:
    """全部成功才返回。任一失败或超出预算：其余的取消，已开始复制的目标键在 DISCARD_BUDGET_SECONDS
    内尽力删除（没开始的不删），抛 TemplateCopyFailed（整次发布失败，spec §5.3 第 5 步）。"""
    if not jobs:
        return
    gate = asyncio.Semaphore(concurrency)
    # 记「已开始」而非「已完成」：被取消的在途复制在服务端可能已经完成
    started: list[str] = []

    async def one(job: CopyJob) -> None:
        async with gate:
            started.append(job.target_key)
            try:
                await storage.copy_object(job.source_key, job.target_key)
            except Exception as exc:
                log.warning(
                    "canvas template copy failed source=%s target=%s: %r",
                    job.source_key,
                    job.target_key,
                    exc,
                )
                raise

    try:
        async with asyncio.timeout(budget):
            async with asyncio.TaskGroup() as group:
                for job in jobs:
                    group.create_task(one(job))
    except BaseException as exc:  # 超时、任务组失败与请求取消均须补偿已开始复制的对象
        log.warning(
            "canvas template copy aborted jobs=%d started=%d: %r", len(jobs), len(started), exc
        )
        await discard_within_budget(storage, started)
        if not isinstance(exc, Exception):
            raise  # 取消继续传播，不能包装成可重试的业务错误
        raise TemplateCopyFailed(COPY_FAILED) from exc


async def enqueue_template_cleanup(arq_pool: Any, template_id: uuid.UUID) -> None:
    """模版更新 / 编辑保存提交之后入队清理不再引用的示例文件。

    入队失败只记日志：不再引用的行与文件由每日清理 sweep_canvas_template_orphans
    补删（超过一天的）。"""
    try:
        await arq_pool.enqueue_job("cleanup_canvas_template_assets", str(template_id))
    except Exception as exc:
        log.warning("canvas template cleanup enqueue failed template=%s: %s", template_id, exc)
