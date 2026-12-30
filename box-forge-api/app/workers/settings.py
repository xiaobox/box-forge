"""arq WorkerSettings：worker 进程入口。

启动命令（worker 容器或本地）：
    arq app.workers.settings.WorkerSettings
"""

from __future__ import annotations

import asyncio
from typing import Any, ClassVar

from arq import cron, func
from arq.connections import RedisSettings, create_pool

from app.canvas.executor import new_advance_gate
from app.infra.db import create_engine, create_session_factory
from app.infra.object_storage import ObjectStorage
from app.infra.redis import create_redis_client
from app.observability.db_health import check_database_health
from app.observability.events import RedisEventBus
from app.observability.health_monitor import HEARTBEAT_INTERVAL_SECONDS, record_worker_heartbeat
from app.observability.logging import configure_logging
from app.observability.orphan_scanner import scan_stuck_generations
from app.observability.ucloud_cloudmonitor import check_ucloud_cloudmonitor_health
from app.providers.factory import build_provider_registry
from app.settings import get_settings
from app.workers.job_budget import JOB_TIMEOUT_SECONDS
from app.workers.jobs import (
    advance_canvas_run,
    auto_tag_asset,
    backfill_auto_tags,
    backfill_card_previews,
    backfill_derived_acl,
    backfill_thumbnails,
    cleanup_canvas_template_assets,
    cleanup_deleted_asset,
    cleanup_generation_provider_responses,
    cleanup_toolkit_sprite_runs,
    evolve_auto_tag_taxonomy,
    ping,
    poll_generation,
    report_ucloud_daily_cost,
    run_generation,
    sweep_canvas_template_orphans,
    weekly_cleanup_generation_provider_responses,
)
from app.workers.jobs.canvas_run import sweep_canvas_runs, sweep_schedule
from app.workers.jobs.tts_cleanup import cleanup_stale_tts_previews


def _redis_settings() -> RedisSettings:
    return RedisSettings.from_dsn(get_settings().redis_url)


async def _heartbeat_loop(redis_client: Any) -> None:
    """每 30s 写一次 worker:heartbeat。Cancelled 时干净退出。"""
    try:
        while True:
            await record_worker_heartbeat(redis_client)
            await asyncio.sleep(HEARTBEAT_INTERVAL_SECONDS)
    except asyncio.CancelledError:
        raise


async def _run_orphan_scan(session_factory: Any, storage: Any) -> None:
    """fire-and-forget orphan + stuck scan；自身失败仅 log 不抛."""
    from app.observability.logging import get_logger
    from app.observability.orphan_scanner import scan_and_cleanup

    log = get_logger("worker.startup")
    try:
        summary = await scan_and_cleanup(session_factory, storage)
        log.info(
            "startup_orphan_scan_done",
            orphans=summary["orphans"],
            stuck=summary["stuck"],
        )
    except Exception as e:
        log.error(
            "startup_orphan_scan_failed",
            error_type=type(e).__name__,
            error=str(e),
        )


async def _startup(ctx: dict[str, Any]) -> None:
    # 结构化日志：worker 也要 JSON 输出，否则 promtail 抓到的是纯文本，
    # 接口约定 §3.1 的 `{service="worker"} | json | event=~...` 永远 0 命中
    configure_logging(json_output=True, level="INFO")
    settings = get_settings()
    engine = create_engine(settings)
    ctx["_engine"] = engine
    ctx["session_factory"] = create_session_factory(engine)
    redis_client = create_redis_client(settings)
    ctx["_redis_client"] = redis_client
    ctx["storage"] = ObjectStorage(settings, url_cache=redis_client)
    ctx["event_bus"] = RedisEventBus(redis_client)
    ctx["registry"] = build_provider_registry(settings)
    # Phase 3: poll_generation 需要自调度
    ctx["arq_pool"] = await create_pool(RedisSettings.from_dsn(settings.redis_url))
    # 画布推进共用一个信号量（arq 给每个任务的 ctx 是这份的浅拷贝，必须在这里建）
    ctx["canvas_advance_gate"] = new_advance_gate()
    # 心跳：worker 进程内一个 background task 周期写 worker:heartbeat
    ctx["_heartbeat_task"] = asyncio.create_task(_heartbeat_loop(redis_client))
    # orphan scan：fire-and-forget background task，不阻塞 worker startup
    ctx["_orphan_scan_task"] = asyncio.create_task(
        _run_orphan_scan(ctx["session_factory"], ctx["storage"])
    )


async def _shutdown(ctx: dict[str, Any]) -> None:
    for task_key in ["_heartbeat_task", "_orphan_scan_task"]:
        task = ctx.get(task_key)
        if task is not None:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
    pool = ctx.get("arq_pool")
    if pool is not None:
        await pool.close()
    rc = ctx.get("_redis_client")
    if rc is not None:
        await rc.aclose()
    engine = ctx.get("_engine")
    if engine is not None:
        await engine.dispose()


class WorkerSettings:
    functions: ClassVar = [
        ping,
        run_generation,
        poll_generation,
        cleanup_deleted_asset,
        backfill_thumbnails,
        backfill_card_previews,
        backfill_derived_acl,
        # 存量补扫:job 内 600s 预算主动收尾 + arq 层 1800s 双保险。默认 900s 曾把
        # 生产串行首批 500 条在第 ~330 条杀掉(2026-09-03T02:37:50 TimeoutError),
        # job 失败无自续跑、补扫停摆。
        func(backfill_auto_tags, timeout=1800),
        cleanup_generation_provider_responses,
        cleanup_toolkit_sprite_runs,
        cleanup_stale_tts_previews,
        report_ucloud_daily_cost,
        auto_tag_asset,
        advance_canvas_run,
        cleanup_canvas_template_assets,
        sweep_canvas_template_orphans,
    ]
    # arq cron uses the worker container clock (UTC in production).
    # 11:00 UTC = 19:00 Asia/Shanghai for the daily AstraFlow cost report.
    # Sunday 20:10 UTC = Monday 04:10 Hong Kong, a low-traffic weekly window.
    #
    # 固定 job_id 只给周期远大于 keep_result 的日 / 周级 cron。arq 在结果键还在时
    # 拒绝同 id 入队，5 分钟级的 cron 配固定 id 会在上一跳结果保留的一小时里每跳
    # 都被吞，实际约一小时一次。不配 job_id 时 arq 用「名字 + 计划时刻」作 id：计划跳
    # 在多 worker 同时在线、滚动部署新旧 worker 重叠时只跑一次（结果键保留期内），
    # 下一跳照常入队；run_at_startup 的启动跳 id 带启动时刻，每次进程启动都会跑一次。
    cron_jobs: ClassVar = [
        cron(
            check_database_health,
            name="check_database_health",
            minute=set(range(0, 60, 5)),
            second=0,
            run_at_startup=True,
            timeout=30,
            keep_result=3600,
            max_tries=1,
        ),
        cron(
            check_ucloud_cloudmonitor_health,
            name="check_ucloud_cloudmonitor_health",
            minute=set(range(0, 60, 5)),
            second=30,
            run_at_startup=True,
            timeout=60,
            keep_result=3600,
            max_tries=1,
        ),
        cron(
            scan_stuck_generations,
            name="scan_stuck_generations",
            minute=set(range(0, 60, 5)),
            second=15,
            run_at_startup=False,
            timeout=60,
            keep_result=3600,
            max_tries=1,
        ),
        cron(
            report_ucloud_daily_cost,
            name="report_ucloud_daily_cost",
            hour=11,
            minute=0,
            second=0,
            job_id="report_ucloud_daily_cost",
            timeout=120,
            keep_result=3600,
            max_tries=1,
        ),
        cron(
            weekly_cleanup_generation_provider_responses,
            name="weekly_cleanup_generation_provider_responses",
            weekday="sun",
            hour=20,
            minute=10,
            second=0,
            job_id="weekly_cleanup_generation_provider_responses",
            timeout=600,
            keep_result=3600,
            max_tries=1,
        ),
        cron(
            evolve_auto_tag_taxonomy,
            name="evolve_auto_tag_taxonomy",
            weekday="sun",
            hour=21,
            minute=0,
            second=0,
            job_id="evolve_auto_tag_taxonomy",
            timeout=600,
            keep_result=3600,
            max_tries=1,
        ),
        cron(
            cleanup_toolkit_sprite_runs,
            name="cleanup_toolkit_sprite_runs",
            hour=3,
            minute=30,
            job_id="cleanup_toolkit_sprite_runs",
            timeout=300,
            keep_result=3600,
        ),
        cron(
            cleanup_stale_tts_previews,
            name="cleanup_stale_tts_previews",
            hour=4,
            minute=15,
            job_id="cleanup_stale_tts_previews",
            timeout=300,
            keep_result=3600,
        ),
        # 画布模版示例文件的孤儿清理（第 4 批 spec §5.7）：日级，固定 job_id 只在一天一跳时安全
        cron(
            sweep_canvas_template_orphans,
            name="sweep_canvas_template_orphans",
            hour=4,
            minute=45,
            job_id="sweep_canvas_template_orphans",
            timeout=600,
            keep_result=3600,
        ),
        # 画布兜底扫描（spec §7.7）：不设固定 job_id——arq 在结果保留期内拒绝同 id 入队，
        # 固定 id 会让每分钟一跳变成一小时一跳；arq 默认按每一跳的时刻生成 id，同一跳仍只入队一次
        cron(
            sweep_canvas_runs,
            name="sweep_canvas_runs",
            **sweep_schedule(get_settings().canvas_sweep_interval_seconds),
            run_at_startup=True,
            timeout=60,
            keep_result=3600,
            max_tries=1,
        ),
    ]
    redis_settings: ClassVar = _redis_settings()
    max_jobs: ClassVar = 50  # 全部 job 是 IO-bound(上游 HTTP/S3)；默认 10 会挤占
    # poll_generation 槽位，高峰期轮询排队分钟级(spec §5.1-5)
    job_timeout: ClassVar = JOB_TIMEOUT_SECONDS  # 15 min；run_generation 按 job_budget 在此之前收尾
    job_completion_wait: ClassVar = 900  # SIGTERM 时最多等当前视频任务完成，避免部署中途 cancel
    keep_result: ClassVar = 3600  # 结果在 redis 留 1h
    on_startup = _startup
    on_shutdown = _shutdown
