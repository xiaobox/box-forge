"""异步 SQLAlchemy 引擎与会话工厂。"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from typing import Any

from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.settings import Settings

# pool_size=5 + max_overflow=10：基础 5 个连接 + 最多额外 10 个临时连接，即单进程上限 15 条连接。
#
# 连接预算算式（2026-07 workers=2 调和后）：生产同时连 DB 的进程 = api(2 个
# uvicorn worker) + api2(2 个) + worker(1 个 arq) = 5 个进程，各自持有一份
# 独立 engine pool。若沿用旧 pool_size=10+max_overflow=20，5×30=150 会超
# UDB `max_connections=100`。改成 5+10 后 5×15=75 < 100（留出 superuser /
# 监控连接余量）。且 T15 已把媒体 /thumb·/card 代理换成 302 直链，当初撑大
# pool 就是为它扛并发 checkout，现在这条压力已消除，缩回更安全的预算。
# 画布执行器的同时推进上限由这两个数推出（app/canvas/executor.py MAX_CONCURRENT_ADVANCES）。
POOL_SIZE = 5
MAX_OVERFLOW = 10


def is_transient_db_disconnect(exc: BaseException) -> bool:
    """exc 是否为「连接瞬断」——只读 GET 场景可安全换连接重试一次。

    pool_pre_ping 只在 checkout 时挡掉 stale 连接；连接在查询执行途中被对端/
    网络/进程关闭(failover / 重新部署 dispose engine / 网络抖动)它管不了，
    会冒成未捕获 500。这类异常换一条健康连接重放幂等查询即可恢复。

    覆盖三类：
      1. SQLAlchemy 已判定断连并 invalidate 该连接
      2. PostgreSQL class-08 连接异常 SQLSTATE（含 asyncpg 在 mid-flight 丢
         transport 时合成的 ConnectionDoesNotExistError，sqlstate 08003）
      3. asyncpg transport 层 InterfaceError（无 sqlstate，按类型识别）
    """
    if not isinstance(exc, DBAPIError):
        return False
    if exc.connection_invalidated:
        return True
    orig = getattr(exc, "orig", None)
    if orig is None:
        return False
    sqlstate = getattr(orig, "sqlstate", None)
    if isinstance(sqlstate, str) and sqlstate.startswith("08"):
        return True
    orig_type = type(orig)
    is_asyncpg = orig_type.__module__.split(".")[0] == "asyncpg"
    return is_asyncpg and orig_type.__name__ == "InterfaceError"


def create_engine(settings: Settings) -> AsyncEngine:
    """根据 Settings 建一个 AsyncEngine。

    pool_pre_ping=True 让连接复用前先 ping 一下，避免 idle 后被 PG 断开导致首请求 500。
    连接池大小见模块顶部 POOL_SIZE / MAX_OVERFLOW 的连接预算算式。
    pool_recycle=1800：30min 连接复用时限，避免 LB 断掉空闲连接。
    """
    return create_async_engine(
        settings.database_url,
        pool_pre_ping=True,
        pool_size=POOL_SIZE,
        max_overflow=MAX_OVERFLOW,
        pool_recycle=1800,
        future=True,
    )


def create_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    """与给定 engine 绑定的 session 工厂；每次 `async with factory() as s` 出一个 session。"""
    return async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )


async def restart_as_repeatable_read(session: AsyncSession) -> None:
    """结束当前事务，以可重复读重开：之后的查询都读同一份数据库快照。

    当前事务只能有读。会话里有待写对象（new / dirty / deleted）时抛 RuntimeError，
    不把它们随 commit 悄悄落库；直接 execute 的写语句不在会话对象里，挡不住，由调用方保证。
    用 commit 而不用 rollback 结束：rollback 会让会话里已加载的对象全部过期，
    async 下之后再访问属性会触发懒加载报错（会话工厂 expire_on_commit=False，commit 不过期）。
    """
    if session.new or session.dirty or session.deleted:
        raise RuntimeError("会话里有未提交的写入，不能以可重复读重开事务")
    await session.commit()
    await session.connection(execution_options={"isolation_level": "REPEATABLE READ"})


async def short_session(session_factory: Any, fn: Callable[[Any], Awaitable[Any]]) -> Any:
    """一次性短 session：SSE 长连接不能持有数据库连接（兼容性约束）。

    放在 infra 而不是 app.api 下：画布准入依赖（app/canvas/access.py）也要用，
    从 app.api.sse_resume 取会形成 access → sse_resume → app.api.v1 → canvases → access 的循环导入。
    """
    session = session_factory()
    try:
        return await fn(session)
    finally:
        await asyncio.shield(session.close())
