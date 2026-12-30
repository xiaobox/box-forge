"""FastAPI 应用工厂。"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any, cast

from arq.connections import RedisSettings, create_pool
from fastapi import FastAPI, Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from prometheus_fastapi_instrumentator import Instrumentator
from sqlalchemy.ext.asyncio import AsyncEngine

from app.api.v1 import api_router
from app.canvas.builtin_examples.sync import SyncReport, run_builtin_examples_sync
from app.canvas.model_catalog import validate_series_table
from app.infra.db import create_engine, create_session_factory
from app.infra.object_storage import ObjectStorage
from app.infra.redis import create_redis_client
from app.middleware.feishu_error_alert import FeishuErrorAlertMiddleware
from app.middleware.read_retry import ReadRetryMiddleware
from app.observability.db_health import collect_database_metrics, mark_database_metrics_down
from app.observability.events import RedisEventBus
from app.observability.health_monitor import check_db_connectable, check_worker_heartbeat
from app.observability.logging import configure_logging, get_logger
from app.observability.ucloud_cloudmonitor import collect_ucloud_cloudmonitor_metrics
from app.providers.factory import build_provider_registry
from app.schemas.meta import HealthOut
from app.services.discover_service import refresh_discover_caches
from app.settings import Settings, get_settings

# 发现页全局缓存（标签统计 + 关键词计数）后台刷新间隔；必须 < 两份缓存的 300s TTL，
# 请求侧才永远命中热缓存（生产实测两个 api 副本各自冷缓存时首页 1.9s）。
DISCOVER_CACHE_REFRESH_SECONDS = 240


async def _discover_cache_refresh_loop(session_factory: Any, log: Any) -> None:
    """启动立即刷新一次发现页全局缓存，之后每 240s 刷新一次。

    刷新失败只 warning（下一轮再试，不炸 lifespan）；Cancelled 时干净退出。
    """
    try:
        while True:
            try:
                async with session_factory() as session:
                    await refresh_discover_caches(session)
            except Exception as exc:
                log.warning("discover_cache_refresh_failed", error=str(exc))
            await asyncio.sleep(DISCOVER_CACHE_REFRESH_SECONDS)
    except asyncio.CancelledError:
        log.info("discover_cache_refresh_loop_cancelled")
        raise


async def _worker_heartbeat_loop(
    redis_client: Any,
    settings: Settings,
    log: Any,
) -> None:
    """每 60s 跑一次 check_worker_heartbeat。Cancelled 时干净退出。"""
    try:
        while True:
            await asyncio.sleep(60)
            await check_worker_heartbeat(redis_client, settings)
    except asyncio.CancelledError:
        log.info("heartbeat_loop_cancelled")
        raise


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    app.state.settings = settings
    configure_logging(json_output=True, level="INFO")
    log = get_logger("box.lifespan")

    _engine_owned = False
    if not getattr(app.state, "session_factory", None):
        engine = create_engine(settings)
        app.state._engine = engine
        app.state.session_factory = create_session_factory(engine)
        _engine_owned = True

    # DB 启动检查：engine 是本 lifespan 创建的（非测试注入）时才跑 ping
    if _engine_owned:
        await check_db_connectable(app.state._engine, settings)

    # 先建 redis client(给 ObjectStorage 的 presigned URL cache + EventBus 共用)
    if not getattr(app.state, "_redis_client", None):
        app.state._redis_client = create_redis_client(settings)

    if not getattr(app.state, "storage", None):
        storage = ObjectStorage(settings, url_cache=app.state._redis_client)
        await storage.ensure_bucket()
        app.state.storage = storage
        app.state._storage_owned = True

    if not getattr(app.state, "provider_registry", None):
        app.state.provider_registry = build_provider_registry(settings)

    if not getattr(app.state, "event_bus", None):
        app.state.event_bus = RedisEventBus(app.state._redis_client)
        app.state._event_bus_owned = True

    if not getattr(app.state, "arq_pool", None):
        app.state.arq_pool = await create_pool(RedisSettings.from_dsn(settings.redis_url))
        app.state._arq_pool_owned = True

    # Worker 心跳监控任务（仅当 redis_client 真存在时启动，测试 mock 时跳过）
    heartbeat_task: asyncio.Task[None] | None = None
    if getattr(app.state, "_redis_client", None) is not None:
        heartbeat_task = asyncio.create_task(
            _worker_heartbeat_loop(app.state._redis_client, settings, log)
        )
        app.state._heartbeat_task = heartbeat_task

    discover_refresh_task: asyncio.Task[None] | None = None
    if settings.discover_cache_warmup_enabled:
        discover_refresh_task = asyncio.create_task(
            _discover_cache_refresh_loop(app.state.session_factory, log)
        )
        app.state._discover_cache_refresh_task = discover_refresh_task

    # 画布内置示例（spec 2026-10-07 §6）：一次性后台任务，不挡健康检查；失败只告警，下次启动再试
    builtin_examples_task: asyncio.Task[SyncReport | None] | None = None
    if settings.canvas_builtin_examples_sync_enabled:
        builtin_examples_task = asyncio.create_task(
            run_builtin_examples_sync(
                app.state.session_factory, app.state.storage, app.state.arq_pool, settings
            )
        )
        app.state._builtin_examples_task = builtin_examples_task

    if settings.sprite_matting_enabled:
        try:
            import onnxruntime  # noqa: F401
            import rembg  # noqa: F401
        except Exception as exc:
            log.warning("sprite_matting_deps_missing", error=str(exc))

    log.info(
        "lifespan.startup",
        ucloud=settings.ucloud_enabled,
        mock=settings.mock_provider_enabled,
    )
    yield
    log.info("lifespan.shutdown")

    # 取消 heartbeat / 发现页缓存刷新 / 内置示例写入 task
    for task in (heartbeat_task, discover_refresh_task, builtin_examples_task):
        if task is not None:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    if getattr(app.state, "_arq_pool_owned", False):
        await app.state.arq_pool.close()
    if getattr(app.state, "_event_bus_owned", False):
        await app.state._redis_client.aclose()
    if getattr(app.state, "_storage_owned", False):
        await app.state.storage.close()
    shutdown_engine: AsyncEngine | None = cast(
        AsyncEngine | None, getattr(app.state, "_engine", None)
    )
    if shutdown_engine is not None:
        await shutdown_engine.dispose()


def create_app() -> FastAPI:
    # 画布系列表引用了不存在的模型就不启动（spec §6.4「系列表的每个具体模型都必须在注册表里存在」）
    validate_series_table()
    app = FastAPI(
        title="box-forge",
        version="0.2.0",
        docs_url="/docs",
        redoc_url=None,
        lifespan=lifespan,
    )

    @app.get("/health", response_model=HealthOut, tags=["meta"])
    async def health() -> HealthOut:
        return HealthOut(status="ok", service="box-forge-api")

    # 纯 ASGI middleware,不用 @app.middleware("http") / BaseHTTPMiddleware ——
    # 后者在 client 断开时 cancel 内部 task,把 CancelledError 传到 DB session
    # 导致 asyncpg 连接无法归还 pool,触发大量 SAWarning 与 Loki error 噪音。
    # 详见 app/middleware/feishu_error_alert.py 顶部注释。
    #
    # 注册顺序 = 包裹顺序：后 add 的在更外层。ReadRetry 须在 Feishu 内层 ——
    # 幂等 GET 的连接瞬断先由 ReadRetry 自动重放一次，重试成功 Feishu 就看不到
    # 异常（不告警）；只有重试仍失败才冒到 Feishu 发（已降 P3 的）告警。
    app.add_middleware(ReadRetryMiddleware)
    app.add_middleware(FeishuErrorAlertMiddleware)

    # Prometheus HTTP middleware metrics；/metrics 路由下面手写一层，以便 scrape 前刷新 DB gauges。
    Instrumentator().instrument(app)

    @app.get("/metrics", include_in_schema=False)
    async def metrics() -> Response:
        engine: AsyncEngine | None = cast(AsyncEngine | None, getattr(app.state, "_engine", None))
        if engine is not None:
            try:
                await asyncio.wait_for(collect_database_metrics(engine), timeout=3.0)
            except TimeoutError:
                mark_database_metrics_down()
        try:
            await asyncio.wait_for(collect_ucloud_cloudmonitor_metrics(), timeout=8.0)
        except TimeoutError:
            pass
        return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)

    app.include_router(api_router)
    return app


# uvicorn 入口
app = create_app()
