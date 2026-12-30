"""生产 fatal-path 告警接入：DB 启动连通 + Worker 心跳丢失。

设计：
- check_db_connectable(engine, settings)：SELECT 1 ping，失败 → P0 告警 + 抛
- record_worker_heartbeat(redis_client)：worker 调，写 worker:heartbeat = int(time())
- check_worker_heartbeat(redis_client, settings)：API 周期调，读 ts，超 180s → P0 告警
- _should_send_alert(key, cooldown)：in-process throttle，重启清空
- health_check_alert_cooldown / reset_recovered_alert_cooldowns：定时水位检查的
  分级冷却与「恢复即清零」

关于 worker 长任务与 heartbeat 心跳节奏的关系：
- worker 心跳写在独立的 asyncio task（见 app/workers/settings.py::_heartbeat_loop），
  跟 job 处理是不同 task。即使一个 generation job 跑 10+ 分钟，只要 job 内的所有
  网络调用都是 await（非 sync block），event loop 仍能调度心跳 task，180s 阈值不会
  误报。
- 但如果上游 UCloud httpx 调用**没设 timeout** 而被 TCP 层硬挂，整个 event loop
  会卡，心跳 task 也跑不动 → 真会误报。前置防线：所有 provider httpx call 设
  timeout（已是项目惯例）。180s 阈值给 6× safety margin。
"""

from __future__ import annotations

import time
from collections.abc import Iterable
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.observability.feishu_alerter import send_feishu_alert
from app.observability.logging import get_logger
from app.settings import Settings

logger = get_logger(__name__)

HEARTBEAT_KEY = "worker:heartbeat"
HEARTBEAT_INTERVAL_SECONDS = 30
HEARTBEAT_STALE_SECONDS = 180
ALERT_COOLDOWN_SECONDS = 900  # 15 min
# 定时水位检查（DB 健康 / UCloud 云监控）每 5 分钟跑一次。要立刻处理的 P0 / P1 持续时
# 每 15 分钟提醒一次；P2 及以下的水位类持续超阈值时每小时最多一次，不刷屏。
WATERMARK_ALERT_COOLDOWN_SECONDS = 3600
_URGENT_LEVELS = frozenset({"P0", "P1"})
_TIER_SUFFIXES = ("_warn", "_critical")

_last_alert: dict[str, float] = {}


def _should_send_alert(key: str, cooldown: float = ALERT_COOLDOWN_SECONDS) -> bool:
    """in-process throttle：避免 flapping 告警刷屏。"""
    now = time.monotonic()
    last = _last_alert.get(key)
    if last is not None and (now - last) < cooldown:
        return False
    _last_alert[key] = now
    return True


def health_check_alert_cooldown(level: str) -> float:
    return ALERT_COOLDOWN_SECONDS if level in _URGENT_LEVELS else WATERMARK_ALERT_COOLDOWN_SECONDS


def _metric_of(key: str) -> str:
    for suffix in _TIER_SUFFIXES:
        if key.endswith(suffix):
            return key[: -len(suffix)]
    return key


def reset_recovered_alert_cooldowns(prefix: str, active_keys: Iterable[str]) -> None:
    """prefix 下本轮已不再告警的指标清掉冷却记录：恢复正常后再复发，下一轮就提醒。

    同一指标的 _warn / _critical 两档视为同一个问题：还在任一档就保留两档的记录，
    在两档间来回不算恢复。只在本轮指标确实采到时调用——采集失败看不到指标，不算恢复。
    """
    active_metrics = {_metric_of(key) for key in active_keys}
    for key in [k for k in _last_alert if k.startswith(prefix)]:
        if _metric_of(key) not in active_metrics:
            del _last_alert[key]


async def check_db_connectable(engine: AsyncEngine, settings: Settings) -> None:
    """启动时调一次：连不上 → 发 P0 告警 + 抛，让 docker 重启。

    不做 throttle——启动期的真实问题应该每次都告。
    """
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
    except Exception as exc:
        await send_feishu_alert(
            level="P0",
            title="box-forge DB 启动连接失败",
            body=f"engine 创建后 SELECT 1 失败：{type(exc).__name__}: {exc}",
            settings=settings,
        )
        logger.error("db_startup_check_failed", error=str(exc), error_type=type(exc).__name__)
        raise


async def record_worker_heartbeat(redis_client: Any) -> None:
    """worker 写心跳。失败仅 log warn，不抛。"""
    try:
        await redis_client.set(HEARTBEAT_KEY, str(int(time.time())))
    except Exception as exc:
        logger.warning(
            "worker_heartbeat_write_failed",
            error_type=type(exc).__name__,
            error=str(exc),
        )


async def check_worker_heartbeat(redis_client: Any, settings: Settings) -> None:
    """API 周期调：读 ts，超 180s 没更新 → P0 告警。

    应用 15min cooldown，失败不抛。
    """
    try:
        raw = await redis_client.get(HEARTBEAT_KEY)
    except Exception as exc:
        logger.warning(
            "worker_heartbeat_read_failed",
            error_type=type(exc).__name__,
            error=str(exc),
        )
        return

    if raw is None:
        # 启动后第一次还没心跳——只在足够久之后才告警；这里无 ts 不能判断
        return

    try:
        last_ts = int(raw)
    except (TypeError, ValueError):
        return

    age = int(time.time()) - last_ts
    if age > HEARTBEAT_STALE_SECONDS:
        if _should_send_alert("worker_heartbeat_lost"):
            await send_feishu_alert(
                level="P0",
                title="box-forge Worker 心跳丢失",
                body=(
                    f"worker:heartbeat 最近一次更新在 {age}s 前"
                    f"（阈值 {HEARTBEAT_STALE_SECONDS}s）。worker 容器可能已挂或网络中断。"
                ),
                settings=settings,
            )
            logger.warning("worker_heartbeat_alert_sent", age_seconds=age)


def reset_alert_state_for_tests() -> None:
    """单测 helper：清 throttle 字典。"""
    _last_alert.clear()
