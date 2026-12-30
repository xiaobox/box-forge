"""Worker startup 扫 DB-orphan asset + stuck generation.

设计（参考 接口约定 §4.5）：
- 扫 assets where source='generated' AND deleted_at IS NULL
- per row head_object 验证 storage 存在；缺失 → soft delete
- 同时清 stuck generation：正在轮询的异步任务按它自己的轮询总超时 + 缓冲，从
  started_at 起算；同步 / 未进入轮询的按 queued_at 30min（有专属轮询超时的数字人
  沿用其专属阈值）
- 串行 + rate limit（每 100 行 sleep 0.1s）避免压垮 US3 API
- log 每条软删 + 总结
- fire-and-forget background task，不阻塞 worker startup
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import and_, case, func, not_, or_, select, update

from app.models import Asset, Generation
from app.observability.feishu_alerter import send_feishu_alert
from app.observability.logging import get_logger
from app.settings import get_settings
from app.workers.poll_timeouts import POLL_STUCK_BUFFER, poll_timeouts

logger = get_logger(__name__)

BATCH_SIZE = 100
RATE_LIMIT_SLEEP = 0.1
STUCK_THRESHOLD = timedelta(minutes=30)
# 熔断:单轮缺失比例 > 10%(且总数 ≥ 10)= 大概率是 bucket 配错 / storage 大面积
# 异常,继续逐行软删会清空全库。abort 本轮 + P1 告警,留给人工核查。
BREAKER_MIN_TOTAL = 10
BREAKER_MISSING_RATIO = 0.10


async def scan_and_cleanup(session_factory: Any, storage: Any) -> dict[str, int]:
    """主入口：扫 orphan + 清 stuck。返回 {orphans, stuck}."""
    orphan_count = await _scan_orphan_assets(session_factory, storage)
    stuck_count = await _cancel_stuck_generations(session_factory)
    logger.info(
        "orphan_scan_complete",
        orphans_soft_deleted=orphan_count,
        stuck_cancelled=stuck_count,
    )
    return {"orphans": orphan_count, "stuck": stuck_count}


async def scan_stuck_generations(ctx: dict[str, Any]) -> dict[str, int]:
    """arq cron 入口：每 5 分钟清一次 stuck generation。

    startup 的 scan_and_cleanup 仍保留（部署后立即清一轮 orphan + stuck）；
    cron 覆盖「运行中途产生的 stuck」——kill / job_timeout 时年龄 < 阈值的
    generation 之前要等下一次部署的 startup 扫描才被清，卡死无上界。
    asset orphan 扫描不进 cron（每 5 分钟全表 head US3 太重，startup 一次够）。
    """
    stuck_count = await _cancel_stuck_generations(ctx["session_factory"])
    return {"stuck": stuck_count}


async def _scan_orphan_assets(session_factory: Any, storage: Any) -> int:
    """扫 assets 表，head_object 缺失 → 软删（先全量 head，过熔断检查再删）。"""
    async with session_factory() as session:
        stmt = select(Asset.id, Asset.storage_key, Asset.generation_id).where(
            Asset.source == "generated",
            Asset.deleted_at.is_(None),
        )
        result = await session.execute(stmt)
        rows = result.all()

    # 第一阶段:全量 head,只收集缺失行(head 抛错的行既不算缺失也不软删)
    missing: list[tuple[Any, str, Any]] = []
    for i, (asset_id, storage_key, gen_id) in enumerate(rows):
        try:
            exists = await storage.head_object(storage_key)
        except Exception as e:
            logger.warning(
                "orphan_scan_head_failed",
                asset_id=str(asset_id),
                storage_key=storage_key,
                error_type=type(e).__name__,
                error=str(e)[:256],
            )
        else:
            if not exists:
                missing.append((asset_id, storage_key, gen_id))

        if (i + 1) % BATCH_SIZE == 0:
            await asyncio.sleep(RATE_LIMIT_SLEEP)

    # 熔断:缺失比例异常 = 大概率配置错误(bucket 写错 / region 迁移新桶未建)
    # 或 storage 大面积故障,本轮一条都不软删,P1 告警留人工核查。
    total = len(rows)
    if total >= BREAKER_MIN_TOTAL and len(missing) / total > BREAKER_MISSING_RATIO:
        sample_keys = [key for _, key, _ in missing[:5]]
        logger.error(
            "orphan_scan_breaker_tripped",
            total=total,
            missing=len(missing),
            sample_keys=sample_keys,
        )
        await send_feishu_alert(
            level="P1",
            title="box-forge orphan 扫描熔断:存储缺失比例异常",
            body=(
                f"本轮扫描 {total} 条 asset,{len(missing)} 条 head_object 缺失"
                f"(> {BREAKER_MISSING_RATIO:.0%} 阈值)。已放弃本轮软删。\n"
                "大概率是 bucket 配置错误(env 桶名 / region endpoint)或 US3 大面积"
                "异常;请先核对 .env.prod 的 S3 配置再决定是否人工清理。\n"
                f"缺失样例: {', '.join(sample_keys)}"
            ),
            settings=get_settings(),
        )
        return 0

    # 第二阶段:逐条软删
    soft_deleted = 0
    for asset_id, storage_key, gen_id in missing:
        try:
            async with session_factory() as session:
                await session.execute(
                    update(Asset).where(Asset.id == asset_id).values(deleted_at=datetime.now(UTC))
                )
                await session.commit()
            soft_deleted += 1
            logger.warning(
                "orphan_asset_soft_deleted",
                asset_id=str(asset_id),
                generation_id=str(gen_id) if gen_id else None,
                storage_key=storage_key,
            )
        except Exception as e:
            logger.warning(
                "orphan_asset_soft_delete_failed",
                asset_id=str(asset_id),
                storage_key=storage_key,
                error_type=type(e).__name__,
                error=str(e)[:256],
            )
            continue

    return soft_deleted


async def _cancel_stuck_generations(session_factory: Any) -> int:
    """清 stuck generation。

    - 正在轮询（running 且已拿到外部任务 id）：该 kind 的轮询总超时（与 poll_generation
      同一来源 poll_timeouts）+ 缓冲，同样从 started_at（缺省 queued_at）起算。到点由
      轮询链自己判超时失败，扫描只兜底断掉的轮询链
    - 未进入轮询（排队 / 提交中 / 同步生成）：queued_at 30min；有专属轮询超时的 kind
      （数字人）沿用其专属阈值
    """
    now = datetime.now(UTC)
    timeouts = poll_timeouts(get_settings())

    def poll_deadline(minutes: int) -> datetime:
        return now - (timedelta(minutes=minutes) + POLL_STUCK_BUFFER)

    own_deadlines = {kind: poll_deadline(m) for kind, m in timeouts.by_kind.items()}
    polling_deadline = case(
        own_deadlines,
        value=Generation.kind,
        else_=poll_deadline(timeouts.default_minutes),
    )
    pre_polling_deadline = case(
        own_deadlines,
        value=Generation.kind,
        else_=now - STUCK_THRESHOLD,
    )
    polling = and_(Generation.status == "running", Generation.external_id.is_not(None))
    poll_clock = func.coalesce(Generation.started_at, Generation.queued_at)
    async with session_factory() as session:
        result = await session.execute(
            update(Generation)
            .where(
                Generation.status.in_(["queued", "running"]),
                or_(
                    and_(polling, poll_clock < polling_deadline),
                    and_(not_(polling), Generation.queued_at < pre_polling_deadline),
                ),
            )
            .values(
                status="cancelled",
                completed_at=datetime.now(UTC),
                error_code="worker_killed_stuck",
                error_message="worker pipeline killed before completion",
            )
            .returning(Generation.id)
        )
        cancelled_ids = list(result.scalars().all())
        await session.commit()

    for gen_id in cancelled_ids:
        logger.warning("stuck_generation_cancelled", generation_id=str(gen_id))

    return len(cancelled_ids)
