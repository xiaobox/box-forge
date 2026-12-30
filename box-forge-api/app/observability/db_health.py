"""PostgreSQL health metrics + Feishu threshold alerts."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from prometheus_client import Gauge
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.observability.feishu_alerter import send_feishu_alert
from app.observability.health_monitor import (
    _should_send_alert,
    health_check_alert_cooldown,
    reset_recovered_alert_cooldowns,
)
from app.observability.logging import get_logger
from app.settings import Settings, get_settings

logger = get_logger(__name__)

_KNOWN_CONNECTION_STATES = (
    "active",
    "idle",
    "idle in transaction",
    "idle in transaction (aborted)",
    "fastpath function call",
    "disabled",
    "unknown",
)

_DB_UP = Gauge("box_forge_db_up", "PostgreSQL scrape success, 1 for up and 0 for down.")
_DB_SIZE_BYTES = Gauge("box_forge_db_size_bytes", "Current PostgreSQL database size in bytes.")
_DB_TABLE_SIZE_BYTES = Gauge(
    "box_forge_db_table_size_bytes",
    "PostgreSQL table total relation size in bytes.",
    ["table"],
)
_DB_CONNECTIONS = Gauge(
    "box_forge_db_connections",
    "PostgreSQL connection count by pg_stat_activity state.",
    ["state"],
)
_DB_CONNECTION_USAGE_RATIO = Gauge(
    "box_forge_db_connection_usage_ratio",
    "PostgreSQL connection count divided by max_connections.",
)
_DB_OLDEST_TRANSACTION_SECONDS = Gauge(
    "box_forge_db_oldest_transaction_seconds",
    "Age of the oldest open transaction in seconds.",
)
_DB_GENERATION_LIVE_TUPLES = Gauge(
    "box_forge_db_generation_live_tuples",
    "Estimated live tuple count for the generations table.",
)
_DB_GENERATION_DEAD_TUPLES = Gauge(
    "box_forge_db_generation_dead_tuples",
    "Estimated dead tuple count for the generations table.",
)
_DB_GENERATION_DEAD_TUPLE_RATIO = Gauge(
    "box_forge_db_generation_dead_tuple_ratio",
    "Estimated dead tuple ratio for the generations table.",
)

_DATABASE_HEALTH_SQL = text(
    """
    SELECT
      pg_database_size(current_database())::bigint AS database_size_bytes,
      (
        SELECT count(*)::int
        FROM pg_stat_activity
        WHERE datname = current_database()
      ) AS connection_count,
      (
        SELECT setting::int
        FROM pg_settings
        WHERE name = 'max_connections'
      ) AS max_connections,
      COALESCE(
        (
          SELECT EXTRACT(EPOCH FROM now() - min(xact_start))::float
          FROM pg_stat_activity
          WHERE datname = current_database()
            AND xact_start IS NOT NULL
        ),
        0
      ) AS oldest_transaction_seconds,
      COALESCE(
        (
          SELECT n_live_tup::bigint
          FROM pg_stat_user_tables
          WHERE relname = 'generations'
        ),
        0
      ) AS generation_live_tuples,
      COALESCE(
        (
          SELECT n_dead_tup::bigint
          FROM pg_stat_user_tables
          WHERE relname = 'generations'
        ),
        0
      ) AS generation_dead_tuples
    """
)

_CONNECTION_STATES_SQL = text(
    """
    SELECT COALESCE(state, 'unknown') AS state, count(*)::int AS count
    FROM pg_stat_activity
    WHERE datname = current_database()
    GROUP BY COALESCE(state, 'unknown')
    """
)

_TABLE_SIZES_SQL = text(
    """
    SELECT 'generations' AS table_name,
           COALESCE(pg_total_relation_size(to_regclass('public.generations')), 0)::bigint
             AS size_bytes
    UNION ALL
    SELECT 'assets' AS table_name,
           COALESCE(pg_total_relation_size(to_regclass('public.assets')), 0)::bigint
             AS size_bytes
    """
)


@dataclass(frozen=True)
class DatabaseHealthSnapshot:
    up: bool
    database_size_bytes: int | None = None
    connection_count: int | None = None
    max_connections: int | None = None
    oldest_transaction_seconds: float | None = None
    generation_live_tuples: int | None = None
    generation_dead_tuples: int | None = None
    error: str | None = None

    @property
    def connection_usage_ratio(self) -> float | None:
        if self.connection_count is None or not self.max_connections:
            return None
        return self.connection_count / self.max_connections

    @property
    def generation_dead_tuple_ratio(self) -> float | None:
        live = self.generation_live_tuples
        dead = self.generation_dead_tuples
        if live is None or dead is None:
            return None
        total = live + dead
        if total <= 0:
            return 0.0
        return dead / total


@dataclass(frozen=True)
class DatabaseHealthAlert:
    key: str
    level: str
    title: str
    body: str


def _format_bytes(value: int) -> str:
    gib = value / (1024**3)
    if gib >= 1:
        return f"{gib:.1f}GiB"
    mib = value / (1024**2)
    return f"{mib:.1f}MiB"


def _format_ratio(value: float) -> str:
    return f"{value * 100:.1f}%"


async def _fetch_database_health_snapshot_from_executor(
    executor: Any,
) -> DatabaseHealthSnapshot:
    result = await executor.execute(_DATABASE_HEALTH_SQL)
    row = result.mappings().one()
    return DatabaseHealthSnapshot(
        up=True,
        database_size_bytes=int(row["database_size_bytes"]),
        connection_count=int(row["connection_count"]),
        max_connections=int(row["max_connections"]),
        oldest_transaction_seconds=float(row["oldest_transaction_seconds"]),
        generation_live_tuples=int(row["generation_live_tuples"]),
        generation_dead_tuples=int(row["generation_dead_tuples"]),
    )


async def fetch_database_health_snapshot(session_factory: Any) -> DatabaseHealthSnapshot:
    """Read cheap PostgreSQL catalog/stat views for alert decisions."""
    try:
        async with session_factory() as session:
            return await _fetch_database_health_snapshot_from_executor(session)
    except Exception as exc:
        logger.warning(
            "db_health_snapshot_failed",
            error_type=type(exc).__name__,
            error=str(exc),
        )
        return DatabaseHealthSnapshot(up=False, error=f"{type(exc).__name__}: {exc}")


async def _fetch_connection_states(executor: Any) -> dict[str, int]:
    result = await executor.execute(_CONNECTION_STATES_SQL)
    return {str(row["state"]): int(row["count"]) for row in result.mappings().all()}


async def _fetch_table_sizes(executor: Any) -> dict[str, int]:
    result = await executor.execute(_TABLE_SIZES_SQL)
    return {str(row["table_name"]): int(row["size_bytes"]) for row in result.mappings().all()}


def _apply_database_metrics(
    snapshot: DatabaseHealthSnapshot,
    *,
    connection_states: dict[str, int],
    table_sizes: dict[str, int],
) -> None:
    _DB_UP.set(1 if snapshot.up else 0)
    if snapshot.database_size_bytes is not None:
        _DB_SIZE_BYTES.set(snapshot.database_size_bytes)
    for table in ("generations", "assets"):
        _DB_TABLE_SIZE_BYTES.labels(table=table).set(table_sizes.get(table, 0))
    for state in _KNOWN_CONNECTION_STATES:
        _DB_CONNECTIONS.labels(state=state).set(0)
    for state, count in connection_states.items():
        label = state if state in _KNOWN_CONNECTION_STATES else "unknown"
        _DB_CONNECTIONS.labels(state=label).set(count)
    if snapshot.connection_usage_ratio is not None:
        _DB_CONNECTION_USAGE_RATIO.set(snapshot.connection_usage_ratio)
    if snapshot.oldest_transaction_seconds is not None:
        _DB_OLDEST_TRANSACTION_SECONDS.set(snapshot.oldest_transaction_seconds)
    if snapshot.generation_live_tuples is not None:
        _DB_GENERATION_LIVE_TUPLES.set(snapshot.generation_live_tuples)
    if snapshot.generation_dead_tuples is not None:
        _DB_GENERATION_DEAD_TUPLES.set(snapshot.generation_dead_tuples)
    if snapshot.generation_dead_tuple_ratio is not None:
        _DB_GENERATION_DEAD_TUPLE_RATIO.set(snapshot.generation_dead_tuple_ratio)


def mark_database_metrics_down() -> None:
    """Expose DB scrape failure without clearing the last successful values."""
    _DB_UP.set(0)


async def collect_database_metrics(engine: AsyncEngine) -> None:
    """Refresh Prometheus gauges from PostgreSQL.

    Failures never raise to the /metrics caller; Prometheus should still scrape
    the rest of the process metrics and see box_forge_db_up=0.
    """
    try:
        async with engine.connect() as conn:
            snapshot = await _fetch_database_health_snapshot_from_executor(conn)
            connection_states = await _fetch_connection_states(conn)
            table_sizes = await _fetch_table_sizes(conn)
    except Exception as exc:
        mark_database_metrics_down()
        logger.warning(
            "db_metrics_collect_failed",
            error_type=type(exc).__name__,
            error=str(exc),
        )
        return

    _apply_database_metrics(
        snapshot,
        connection_states=connection_states,
        table_sizes=table_sizes,
    )


def build_database_health_alerts(
    snapshot: DatabaseHealthSnapshot,
    settings: Settings,
) -> list[DatabaseHealthAlert]:
    if not snapshot.up:
        return [
            DatabaseHealthAlert(
                key="db_metrics_collection_failed",
                level="P1",
                title="box-forge DB 监控采集失败",
                body=snapshot.error or "采集 PostgreSQL 健康指标失败，请检查 UDB 连接状态。",
            )
        ]

    alerts: list[DatabaseHealthAlert] = []
    connection_usage = snapshot.connection_usage_ratio
    if connection_usage is not None:
        if connection_usage >= settings.db_alert_connection_usage_critical_ratio:
            alerts.append(
                DatabaseHealthAlert(
                    key="connection_usage_critical",
                    level="P1",
                    title="box-forge DB 数据库连接使用率过高",
                    body=(
                        f"当前连接数 {snapshot.connection_count}/{snapshot.max_connections}"
                        f"（{_format_ratio(connection_usage)}），已超过 P1 阈值 "
                        f"{_format_ratio(settings.db_alert_connection_usage_critical_ratio)}。"
                    ),
                )
            )
        elif connection_usage >= settings.db_alert_connection_usage_warn_ratio:
            alerts.append(
                DatabaseHealthAlert(
                    key="connection_usage_warn",
                    level="P2",
                    title="box-forge DB 数据库连接使用率偏高",
                    body=(
                        f"当前连接数 {snapshot.connection_count}/{snapshot.max_connections}"
                        f"（{_format_ratio(connection_usage)}），已超过 P2 阈值 "
                        f"{_format_ratio(settings.db_alert_connection_usage_warn_ratio)}。"
                    ),
                )
            )

    oldest_xact = snapshot.oldest_transaction_seconds
    if oldest_xact is not None and oldest_xact >= settings.db_alert_oldest_transaction_seconds:
        alerts.append(
            DatabaseHealthAlert(
                key="oldest_transaction",
                level="P2",
                title="box-forge DB 存在长事务",
                body=(
                    f"最老事务已持续 {oldest_xact:.0f}s，超过阈值 "
                    f"{settings.db_alert_oldest_transaction_seconds}s。长事务会阻止 vacuum "
                    "回收空间，容易放大批量删除后的磁盘压力。"
                ),
            )
        )

    dead_tuple_ratio = snapshot.generation_dead_tuple_ratio
    dead_tuples = snapshot.generation_dead_tuples or 0
    if (
        dead_tuple_ratio is not None
        and dead_tuple_ratio >= settings.db_alert_dead_tuple_ratio
        and dead_tuples >= settings.db_alert_dead_tuple_min_count
    ):
        alerts.append(
            DatabaseHealthAlert(
                key="generation_dead_tuple_ratio",
                level="P2",
                title="box-forge DB generations 死元组偏高",
                body=(
                    f"generations dead tuples {dead_tuples}，占比 "
                    f"{_format_ratio(dead_tuple_ratio)}，超过阈值 "
                    f"{_format_ratio(settings.db_alert_dead_tuple_ratio)} 且超过最小数量 "
                    f"{settings.db_alert_dead_tuple_min_count}。"
                    "建议观察 autovacuum 或安排维护窗口。"
                ),
            )
        )

    database_size = snapshot.database_size_bytes
    if database_size is not None and database_size >= settings.db_alert_database_size_bytes:
        alerts.append(
            DatabaseHealthAlert(
                key="database_size",
                level="P2",
                title="box-forge DB 逻辑数据体积偏高",
                body=(
                    f"当前 PostgreSQL database size {_format_bytes(database_size)}，超过阈值 "
                    f"{_format_bytes(settings.db_alert_database_size_bytes)}。"
                ),
            )
        )

    return alerts


_ALERT_KEY_PREFIX = "db_health:"


async def check_database_health(ctx: dict[str, Any]) -> dict[str, Any]:
    settings = get_settings()
    if not settings.db_alert_enabled:
        return {"status": "disabled", "alerts": 0}

    snapshot = await fetch_database_health_snapshot(ctx["session_factory"])
    alerts = build_database_health_alerts(snapshot, settings)
    if snapshot.up:
        reset_recovered_alert_cooldowns(
            _ALERT_KEY_PREFIX, (_ALERT_KEY_PREFIX + alert.key for alert in alerts)
        )
    sent = 0
    for alert in alerts:
        if not _should_send_alert(
            _ALERT_KEY_PREFIX + alert.key, health_check_alert_cooldown(alert.level)
        ):
            continue
        await send_feishu_alert(
            level=alert.level,
            title=alert.title,
            body=alert.body,
            settings=settings,
        )
        sent += 1
        logger.warning(
            "db_health_alert_sent",
            key=alert.key,
            level=alert.level,
            title=alert.title,
        )

    return {"status": "alerted" if sent else "ok", "alerts": sent}


def reset_db_metric_state_for_tests() -> None:
    mark_database_metrics_down()
    _DB_SIZE_BYTES.set(0)
    _DB_CONNECTION_USAGE_RATIO.set(0)
    _DB_OLDEST_TRANSACTION_SECONDS.set(0)
    _DB_GENERATION_LIVE_TUPLES.set(0)
    _DB_GENERATION_DEAD_TUPLES.set(0)
    _DB_GENERATION_DEAD_TUPLE_RATIO.set(0)
    for table in ("generations", "assets"):
        _DB_TABLE_SIZE_BYTES.labels(table=table).set(0)
    for state in _KNOWN_CONNECTION_STATES:
        _DB_CONNECTIONS.labels(state=state).set(0)
