"""共享测试 fixtures。"""

from __future__ import annotations

import os
import re
from collections.abc import AsyncIterator, Iterator

import pytest
from arq.connections import ArqRedis, RedisSettings, create_pool
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

TEST_DATABASE_URL = os.getenv(
    "BOX_FORGE_TEST_DATABASE_URL",
    "postgresql+asyncpg://box:box@127.0.0.1:5432/box_forge_test",
)
# 没有默认值：real_arq 用完要清空整个逻辑库，只在显式指向测试专用库时才用
TEST_ARQ_REDIS_URL = os.getenv("BOX_FORGE_TEST_ARQ_REDIS_URL")


def _set_test_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BOX_FORGE_DATABASE_URL", TEST_DATABASE_URL)
    monkeypatch.setenv("BOX_FORGE_REDIS_URL", "redis://h:6379/0")
    monkeypatch.setenv("BOX_FORGE_JWT_SECRET", "test-secret-32chars-min-aaaaaaaa")
    # 发现页缓存预热后台任务会在 lifespan 启动时对测试库跑聚合，与用例自己
    # 重置 `_TAG_STATS_CACHE` / `_KEYWORD_CACHE` 的时序打架；统一关掉，
    # 只在 tests/test_discover_facets.py 的 lifespan 用例里显式打开。
    monkeypatch.setenv("BOX_FORGE_DISCOVER_CACHE_WARMUP_ENABLED", "false")
    monkeypatch.setenv("BOX_FORGE_CANVAS_ENABLED", "true")
    # 与 autouse 的 _no_builtin_examples_sync 同一个开关（原因见那里），两层都关
    monkeypatch.setenv("BOX_FORGE_CANVAS_BUILTIN_EXAMPLES_SYNC_ENABLED", "false")


@pytest.fixture(autouse=True)
def _no_builtin_examples_sync(monkeypatch: pytest.MonkeyPatch) -> None:
    """内置示例写入（spec 2026-10-07 §6）默认关：它会在 lifespan 启动时写库、发告警，
    与用例自己建的模版和网络隔离打架。只有 tests/test_canvas_builtin_lifespan.py 显式打开。"""
    monkeypatch.setenv("BOX_FORGE_CANVAS_BUILTIN_EXAMPLES_SYNC_ENABLED", "false")


def _make_storage_mock():
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, Mock

    storage = AsyncMock()
    # derived_media_url(asset_card.py) 读 storage.settings 的两个 flag 决定三态；
    # mock 默认走 flag-off（现状/相对路径），与真实 Settings() 默认值一致。
    storage.settings = SimpleNamespace(media_direct_urls=False, media_derived_public_read=False)
    # public_object_url 是同步方法（纯拼接零 IO）；用 Mock 而非 AsyncMock 避免
    # 误返回 coroutine（flag-off 默认不会走到这条路径，这里只是防御性对齐真实签名）。
    storage.public_object_url = Mock(side_effect=lambda key: f"http://minio:9000/box-forge/{key}")
    storage.create_presigned_upload_url = AsyncMock(
        return_value="http://minio:9000/box-forge/uploads/test/file.png?X-Amz-Signature=fake"
    )

    async def _download_url(*args: object, **kwargs: object) -> str:
        # 用 key 拼可识别 URL，方便发现页等用例区分 display/thumbnail；
        # 同时保留 minio:9000 前缀，兼容老用例的断言。
        key = args[0] if args else kwargs.get("key")
        return f"http://minio:9000/box-forge/{key}?X-Amz-Signature=fake"

    storage.create_presigned_download_url = AsyncMock(side_effect=_download_url)
    # 1×1 PNG 字节 — worker 把 input_assets 转 base64 时需要
    storage.get_object_bytes = AsyncMock(
        return_value=(
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
            b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\rIDATx\x9cc\x00"
            b"\x01\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
        )
    )
    storage.ensure_bucket = AsyncMock()
    storage.close = AsyncMock()
    return storage


def _make_arq_pool_mock():
    from unittest.mock import AsyncMock

    pool = AsyncMock()
    pool.close = AsyncMock()
    return pool


def _quote_identifier(value: str) -> str:
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", value):
        raise ValueError(f"unsafe postgres identifier: {value!r}")
    return f'"{value}"'


async def _ensure_test_database(database_url: str) -> None:
    import asyncpg

    url = make_url(database_url)
    database_name = url.database
    if not database_name:
        raise RuntimeError("BOX_FORGE_TEST_DATABASE_URL must include a database name")

    maintenance_db = os.getenv("BOX_FORGE_TEST_MAINTENANCE_DATABASE", "box_forge")
    try:
        conn = await asyncpg.connect(
            user=url.username,
            password=url.password,
            host=url.host or "127.0.0.1",
            port=url.port or 5432,
            database=maintenance_db,
        )
    except OSError as exc:
        raise RuntimeError(
            "PostgreSQL is required for DB tests. Start it with `make dev-infra`."
        ) from exc

    try:
        exists = await conn.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", database_name)
        if not exists:
            await conn.execute(f"CREATE DATABASE {_quote_identifier(database_name)}")
    finally:
        await conn.close()


async def _create_schema(engine: AsyncEngine) -> None:
    """整个 pytest session 建一次 schema。

    先 drop 再 create：上次运行残留的表 / 中途改过 ORM 定义时，保证本次从干净
    结构起步（等价于旧的每测试 reset，只是频率从每测试降到每 session）。
    """
    from app.migrations.feature_access_bridge_v1 import install_canvas_bridge
    from app.models.base import Base

    async with engine.begin() as conn:
        # pgvector: assets.embedding 列 + HNSW 索引依赖该扩展；dev pg 镜像
        # （deploy/postgres-pgvector.Dockerfile）已编译安装,这里只需在测试库启用。
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        # 成环外键（generations.canvas_node_run_id ↔ canvas_node_runs.generation_id，
        # use_alter=True 拆环建表）：`Base.metadata.drop_all` 对 use_alter 外键的
        # DROP CONSTRAINT 不检查是否存在（无 IF EXISTS）——只要 generations 表当前存在
        # 就无条件尝试该语句；测试库若是旧结构（还没这条约束，例如上一次改 ORM 定义前
        # 建的库）会报 UndefinedObjectError 而不是被 IF EXISTS 挡住。改用逐表
        # `DROP TABLE IF EXISTS ... CASCADE` 交给 Postgres 处理依赖顺序与约束清理，
        # 天然幂等、不受 SQLAlchemy 这个边界情况影响（已实测：连跑两遍稳定绿）。
        for table in Base.metadata.tables.values():
            await conn.execute(text(f'DROP TABLE IF EXISTS "{table.name}" CASCADE'))
        await conn.run_sync(Base.metadata.create_all)
        await install_canvas_bridge(conn)


async def _clear_tables(engine: AsyncEngine) -> None:
    """每个测试前清空数据，不重建 schema。

    用 DELETE 而非 TRUNCATE：测试表里只有个位数行，而 TRUNCATE 要拿
    ACCESS EXCLUSIVE 锁 + 重建表文件，实测反而慢近 4 倍（22ms vs 85ms；
    对照旧的 drop_all+create_all 是 126ms）。倒序删避开 FK 依赖。

    全表 UUID 主键，没有 autoincrement 序列需要 RESTART。
    """
    from app.models.base import Base

    async with engine.begin() as conn:
        for table in reversed(Base.metadata.sorted_tables):
            await conn.execute(text(f'DELETE FROM "{table.name}"'))


@pytest.fixture(scope="session")
async def postgres_engine() -> AsyncIterator[AsyncEngine]:
    await _ensure_test_database(TEST_DATABASE_URL)
    engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool, future=True)
    await _create_schema(engine)
    try:
        yield engine
    finally:
        await engine.dispose()


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    """Phase 0 兼容：仅提供 health 等无 DB 路由用。

    预注入 storage / arq_pool / event_bus mock 避免 lifespan 连真 MinIO/Redis；
    InMemoryEventBus 也用于阻止 lifespan 创建真 _redis_client + 启动 heartbeat task。
    """
    _set_test_env(monkeypatch)
    from app.main import create_app
    from app.observability.events import InMemoryEventBus

    app = create_app()
    app.state.storage = _make_storage_mock()
    app.state.arq_pool = _make_arq_pool_mock()
    app.state.event_bus = InMemoryEventBus()
    with TestClient(app) as c:
        yield c


@pytest.fixture
async def db_session(
    postgres_engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[AsyncSession]:
    """PostgreSQL-backed session；每个测试清空数据表，避免污染开发库。"""
    _set_test_env(monkeypatch)
    await _clear_tables(postgres_engine)
    factory = async_sessionmaker(bind=postgres_engine, class_=AsyncSession, expire_on_commit=False)

    async with factory() as session:
        yield session


@pytest.fixture
async def app_with_db(
    monkeypatch: pytest.MonkeyPatch,
    postgres_engine: AsyncEngine,
) -> AsyncIterator[tuple[FastAPI, async_sessionmaker[AsyncSession], AsyncEngine]]:
    """完整 FastAPI app + PostgreSQL session_factory + mock storage，用于路由级测试。"""
    _set_test_env(monkeypatch)
    monkeypatch.setenv("BOX_FORGE_DEV_AUTH_ENABLED", "true")

    from app.main import create_app

    await _clear_tables(postgres_engine)
    factory = async_sessionmaker(bind=postgres_engine, class_=AsyncSession, expire_on_commit=False)

    app = create_app()
    app.state.session_factory = factory  # 覆盖 lifespan 的真 PG factory
    app.state.storage = _make_storage_mock()

    from app.observability.events import InMemoryEventBus
    from app.providers.mock import MockProvider
    from app.providers.registry import ProviderRegistry

    app.state.event_bus = InMemoryEventBus()
    registry = ProviderRegistry()
    registry.register("mock/image", MockProvider())
    app.state.provider_registry = registry
    app.state.arq_pool = _make_arq_pool_mock()

    yield app, factory, postgres_engine


@pytest.fixture
async def db_client(
    app_with_db: tuple[FastAPI, async_sessionmaker[AsyncSession], AsyncEngine],
) -> AsyncIterator[TestClient]:
    """带真 DB + mock storage 的 TestClient。"""
    app, _factory, _engine = app_with_db
    with TestClient(app) as c:
        yield c


@pytest.fixture
async def app_with_db_direct_mode(
    monkeypatch: pytest.MonkeyPatch,
    postgres_engine: AsyncEngine,
) -> AsyncIterator[tuple[FastAPI, async_sessionmaker[AsyncSession], AsyncEngine]]:
    """同 app_with_db，但媒体直链两个 flag 开（spec 2026-07-07 Task 15）。

    用于验证 /thumb /card /projects/{id}/icon 在 direct 模式下改 302 重定向。
    storage mock 的 `.settings` 也需要同步翻两个 flag——derived_media_url
    (asset_card.py) 读的是 `storage.settings`，跟端点里读的 `app.state.settings`
    是两份不同对象，必须都为 True 才会真正走 public_object_url 分支，
    否则 derived_media_url 会静默回退成 api_path（现状相对路径），测不出 302。
    """
    _set_test_env(monkeypatch)
    monkeypatch.setenv("BOX_FORGE_DEV_AUTH_ENABLED", "true")
    monkeypatch.setenv("BOX_FORGE_MEDIA_DIRECT_URLS", "true")
    monkeypatch.setenv("BOX_FORGE_MEDIA_DERIVED_PUBLIC_READ", "true")

    from types import SimpleNamespace

    from app.main import create_app

    await _clear_tables(postgres_engine)
    factory = async_sessionmaker(bind=postgres_engine, class_=AsyncSession, expire_on_commit=False)

    app = create_app()
    app.state.session_factory = factory  # 覆盖 lifespan 的真 PG factory
    storage = _make_storage_mock()
    storage.settings = SimpleNamespace(media_direct_urls=True, media_derived_public_read=True)
    app.state.storage = storage

    from app.observability.events import InMemoryEventBus
    from app.providers.mock import MockProvider
    from app.providers.registry import ProviderRegistry

    app.state.event_bus = InMemoryEventBus()
    registry = ProviderRegistry()
    registry.register("mock/image", MockProvider())
    app.state.provider_registry = registry
    app.state.arq_pool = _make_arq_pool_mock()

    yield app, factory, postgres_engine


@pytest.fixture
async def client_direct_mode(
    app_with_db_direct_mode: tuple[FastAPI, async_sessionmaker[AsyncSession], AsyncEngine],
) -> AsyncIterator[TestClient]:
    """媒体直链 flag 全开的 TestClient；配 app_with_db_direct_mode 使用。"""
    app, _factory, _engine = app_with_db_direct_mode
    with TestClient(app) as c:
        yield c


@pytest.fixture
def event_bus():
    """返回 InMemoryEventBus；测试 SSE 与 worker job 共用。"""
    from app.observability.events import InMemoryEventBus

    return InMemoryEventBus()


@pytest.fixture
def provider_registry():
    """返回带 MockProvider 注册的 Registry；mock/image model_id。"""
    from app.providers.mock import MockProvider
    from app.providers.registry import ProviderRegistry

    reg = ProviderRegistry()
    reg.register("mock/image", MockProvider())
    return reg


@pytest.fixture
def settings(monkeypatch: pytest.MonkeyPatch):
    """共享 Settings 实例。每个用例独立环境，避免相互污染。"""
    _set_test_env(monkeypatch)
    from app.settings import Settings

    return Settings()


@pytest.fixture
def object_storage():
    """共享 storage mock；与 _make_storage_mock 等价，避免 lifespan 重新构造。"""
    return _make_storage_mock()


@pytest.fixture
async def make_user(db_session: AsyncSession):
    """工厂 fixture：异步创建 User 行。

    用法：`u = await make_user(name="alice")`。每次调用 commit + refresh，
    让后续 service 查询能看到。
    """
    counter = {"i": 0}

    async def _create(
        *,
        feishu_open_id: str | None = None,
        name: str = "Test User",
        en_name: str | None = None,
        role: str = "member",
        status: str = "active",
        avatar_url: str | None = None,
        primary_team_id=None,
        secondary_team_id=None,
        managed_primary_team_id=None,
    ):
        from app.models import User

        counter["i"] += 1
        oid = feishu_open_id or f"ou_test_{counter['i']}"
        u = User(
            feishu_open_id=oid,
            name=name,
            en_name=en_name,
            role=role,
            status=status,
            avatar_url=avatar_url,
            primary_team_id=primary_team_id,
            secondary_team_id=secondary_team_id,
            managed_primary_team_id=managed_primary_team_id,
        )
        db_session.add(u)
        await db_session.commit()
        await db_session.refresh(u)
        return u

    return _create


@pytest.fixture
async def make_generation(db_session: AsyncSession):
    """工厂 fixture：异步创建 Generation 行。"""

    async def _create(
        *,
        user_id,
        kind: str = "text_to_image",
        model_id: str = "mock/image",
        status: str = "succeeded",
        prompt: str = "a box forging steel",
        deleted_at=None,
        project_id=None,
    ):
        from app.models import Generation

        g = Generation(
            user_id=user_id,
            kind=kind,
            model_id=model_id,
            status=status,
            prompt=prompt,
            deleted_at=deleted_at,
            project_id=project_id,
        )
        db_session.add(g)
        await db_session.commit()
        await db_session.refresh(g)
        return g

    return _create


@pytest.fixture
async def make_asset(db_session: AsyncSession):
    """工厂 fixture：异步创建 Asset 行。kind 是 String(16)，无 CHECK 约束，
    可塞 'audio' / 'other' 等值用于过滤分支测试。"""
    counter = {"i": 0}

    async def _create(
        *,
        owner_user_id,
        generation_id=None,
        kind: str = "image",
        mime_type: str = "image/png",
        size_bytes: int = 1024,
        storage_key: str | None = None,
        thumbnail_storage_key: str | None = None,
        card_preview_storage_key: str | None = None,
        source: str = "generated",
        width: int | None = 1024,
        height: int | None = 1024,
        duration_seconds: float | None = None,
        deleted_at=None,
        creator_primary_team_id=None,
        creator_secondary_team_id=None,
        project_id=None,
        extra_metadata: dict | None = None,
    ):
        from app.models import Asset

        counter["i"] += 1
        key = storage_key or f"outputs/test/{counter['i']}.png"
        a = Asset(
            owner_user_id=owner_user_id,
            generation_id=generation_id,
            kind=kind,
            mime_type=mime_type,
            size_bytes=size_bytes,
            storage_key=key,
            thumbnail_storage_key=thumbnail_storage_key,
            card_preview_storage_key=card_preview_storage_key,
            source=source,
            width=width,
            height=height,
            duration_seconds=duration_seconds,
            deleted_at=deleted_at,
            creator_primary_team_id=creator_primary_team_id,
            creator_secondary_team_id=creator_secondary_team_id,
            project_id=project_id,
            extra_metadata=extra_metadata or {},
        )
        db_session.add(a)
        await db_session.commit()
        await db_session.refresh(a)
        return a

    return _create


@pytest.fixture
async def current_user(make_user):
    """当前登录用户占位；service 层测试时代表「请求发起者」。"""
    return await make_user(name="Current User", feishu_open_id="ou_current")


@pytest.fixture
async def discover_service(db_session: AsyncSession, settings, object_storage, current_user):
    """DiscoverService 实例，注入 db_session + storage mock + settings。

    is_mine 计算需要 current_user_id;测试沿用 current_user fixture 作为
    「请求发起者」,与 router 层 user.id 注入路径对齐。
    """
    from app.services.discover_service import DiscoverService

    return DiscoverService(
        session=db_session,
        storage=object_storage,
        settings=settings,
        current_user_id=current_user.id,
    )


@pytest.fixture
async def discover_service_direct(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch, current_user
):
    """DiscoverService 用真实 direct-mode ObjectStorage（两个媒体 URL flag 都开）。

    与 `discover_service` 不同：这里不用 storage mock，而是重建一份真实 Settings
    + ObjectStorage（本地 HMAC presign，无网络 IO），验证 card_preview_url /
    display_url 在 direct + public-read 模式下确实切到浏览器直连 URL（spec
    2026-07-07 §4）。
    """
    from app.infra.object_storage import ObjectStorage
    from app.services.discover_service import DiscoverService
    from app.settings import Settings

    _set_test_env(monkeypatch)
    monkeypatch.setenv("BOX_FORGE_MEDIA_DIRECT_URLS", "true")
    monkeypatch.setenv("BOX_FORGE_MEDIA_DERIVED_PUBLIC_READ", "true")
    direct_settings = Settings()
    direct_storage = ObjectStorage(direct_settings)

    return DiscoverService(
        session=db_session,
        storage=direct_storage,
        settings=direct_settings,
        current_user_id=current_user.id,
    )


@pytest.fixture
async def make_primary_team(db_session: AsyncSession):
    counter = {"i": 0}

    async def _create(*, name: str | None = None, color: str | None = "#888"):
        from app.models import TeamPrimary

        counter["i"] += 1
        nm = name or f"Primary {counter['i']}"
        t = TeamPrimary(name=nm, name_normalized=nm.strip().lower(), color=color)
        db_session.add(t)
        await db_session.commit()
        await db_session.refresh(t)
        return t

    return _create


@pytest.fixture
async def make_secondary_team(db_session: AsyncSession):
    counter = {"i": 0}

    async def _create(*, primary_team_id, name: str | None = None, color: str | None = "#888"):
        from app.models import TeamSecondary

        counter["i"] += 1
        nm = name or f"Secondary {counter['i']}"
        t = TeamSecondary(
            primary_team_id=primary_team_id,
            name=nm,
            name_normalized=nm.strip().lower(),
            color=color,
        )
        db_session.add(t)
        await db_session.commit()
        await db_session.refresh(t)
        return t

    return _create


@pytest.fixture
async def make_project(db_session: AsyncSession):
    counter = {"i": 0}

    async def _create(
        *,
        name: str | None = None,
        status: str = "active",
        color: str | None = "#abc",
        icon_storage_key: str | None = None,
    ):
        from app.models import Project

        counter["i"] += 1
        nm = name or f"Project {counter['i']}"
        p = Project(
            name=nm,
            name_normalized=nm.strip().lower(),
            status=status,
            color=color,
            icon_storage_key=icon_storage_key,
        )
        db_session.add(p)
        await db_session.commit()
        await db_session.refresh(p)
        return p

    return _create


@pytest.fixture
async def real_arq() -> AsyncIterator[ArqRedis]:
    """指向测试专用 Redis 逻辑库的真实 arq 连接：固定任务 id 去重、结果键保留、任务过期、
    cron 每跳入队这类 arq 行为要真 Redis 才能验证。用完清空该测试库，所以没设
    BOX_FORGE_TEST_ARQ_REDIS_URL 时跳过用到它的用例，不碰本机 Redis。"""
    if not TEST_ARQ_REDIS_URL:
        pytest.skip("需要 BOX_FORGE_TEST_ARQ_REDIS_URL 指向测试专用的 Redis 逻辑库（用完会清空）")
    settings = RedisSettings.from_dsn(TEST_ARQ_REDIS_URL)
    settings.conn_retries = 0
    pool = await create_pool(settings)
    try:
        yield pool
    finally:
        await pool.flushdb()
        await pool.aclose()


@pytest.fixture
def configured_discovery(monkeypatch: pytest.MonkeyPatch) -> None:
    """让打标和检索的 mock 测试显式开启网关，不改变生成模型目录。"""
    monkeypatch.setenv("BOX_FORGE_DISCOVERY_PROVIDER", "openai")
    monkeypatch.setenv("BOX_FORGE_OPENAI_BASE_URL", "https://discovery.example.com/v1")
