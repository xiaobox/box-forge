"""ObjectStorage.ensure_bucket 必须 create bucket + 配 CORS 两件事都做。

CORS 漏了的话浏览器拿 presigned PUT URL 后 preflight 会被 CORS 阻塞，前端上传永远失败
且不 fail-fast，是上线最坑的一个 gap（spec 2026-05-11 §4.5 提了「CORS 配
https://forge.example.org」但代码层之前没接）。
"""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest
from botocore.exceptions import ClientError

from app.infra.object_storage import ObjectStorage, _is_expected_put_bucket_cors_unsupported
from app.settings import Settings


@pytest.fixture
def settings(monkeypatch: pytest.MonkeyPatch) -> Settings:
    monkeypatch.setenv("BOX_FORGE_DATABASE_URL", "postgresql+asyncpg://u:p@h/d")
    monkeypatch.setenv("BOX_FORGE_REDIS_URL", "redis://h:6379/0")
    monkeypatch.setenv("BOX_FORGE_JWT_SECRET", "test-secret-32chars-min-aaaaaaaa")
    monkeypatch.setenv("BOX_FORGE_S3_BUCKET", "box-forge-test")
    monkeypatch.setenv(
        "BOX_FORGE_S3_CORS_ALLOWED_ORIGINS",
        "https://forge.example.org,http://localhost:5173",
    )
    return Settings()


def _mock_s3_client(storage: ObjectStorage, s3_client: AsyncMock) -> None:
    cm = MagicMock()
    cm.__aenter__ = AsyncMock(return_value=s3_client)
    cm.__aexit__ = AsyncMock(return_value=False)
    # session.client returns the cm directly (it's a context manager factory)
    storage._session.client = MagicMock(return_value=cm)  # type: ignore[method-assign]


@pytest.mark.asyncio
async def test_ensure_bucket_configures_cors_when_bucket_already_exists(
    settings: Settings,
) -> None:
    storage = ObjectStorage(settings)
    s3 = AsyncMock()
    # head_bucket 成功 = bucket 已存在
    _mock_s3_client(storage, s3)

    await storage.ensure_bucket()

    s3.head_bucket.assert_awaited_once_with(Bucket="box-forge-test")
    s3.create_bucket.assert_not_awaited()
    # 关键：即使 bucket 已存在，CORS 也必须重配（幂等覆盖）
    s3.put_bucket_cors.assert_awaited_once()
    call_kwargs = s3.put_bucket_cors.await_args.kwargs
    assert call_kwargs["Bucket"] == "box-forge-test"
    rules = call_kwargs["CORSConfiguration"]["CORSRules"]
    assert len(rules) == 1
    assert rules[0]["AllowedOrigins"] == [
        "https://forge.example.org",
        "http://localhost:5173",
    ]
    assert "GET" in rules[0]["AllowedMethods"]
    assert "PUT" in rules[0]["AllowedMethods"]


@pytest.mark.asyncio
async def test_ensure_bucket_creates_then_configures_cors_when_missing(
    settings: Settings,
) -> None:
    storage = ObjectStorage(settings)
    s3 = AsyncMock()
    s3.head_bucket.side_effect = ClientError(
        {"Error": {"Code": "404", "Message": "Not Found"}}, "HeadBucket"
    )
    _mock_s3_client(storage, s3)

    await storage.ensure_bucket()

    s3.head_bucket.assert_awaited_once()
    s3.create_bucket.assert_awaited_once_with(Bucket="box-forge-test")
    s3.put_bucket_cors.assert_awaited_once()


@pytest.mark.asyncio
async def test_settings_parses_cors_origins_list(settings: Settings) -> None:
    assert settings.s3_cors_allowed_origins_list == [
        "https://forge.example.org",
        "http://localhost:5173",
    ]


def test_known_us3_put_bucket_cors_failure_is_expected() -> None:
    assert _is_expected_put_bucket_cors_unsupported("DeleteBucketCorsErr")
    assert _is_expected_put_bucket_cors_unsupported("NotImplemented")
    assert not _is_expected_put_bucket_cors_unsupported("AccessDenied")


@pytest.mark.asyncio
async def test_ensure_bucket_swallows_put_bucket_cors_failure(settings: Settings) -> None:
    """US3 可能不支持 S3 PutBucketCors API；put_bucket_cors 失败时不能让 lifespan 崩。

    生产 fallback：UCloud 控制台手动配 CORS（部署 SOP §1 prereq 列出）。
    auto put_bucket_cors 是 best-effort backup（MinIO/AWS 上工作，US3 未验证）。
    """
    storage = ObjectStorage(settings)
    s3 = AsyncMock()
    s3.put_bucket_cors.side_effect = ClientError(
        {"Error": {"Code": "NotImplemented", "Message": "API not supported"}},
        "PutBucketCors",
    )
    _mock_s3_client(storage, s3)

    # 不能抛 — fail-soft
    await storage.ensure_bucket()

    s3.head_bucket.assert_awaited_once()
    s3.put_bucket_cors.assert_awaited_once()


@pytest.mark.asyncio
async def test_ensure_bucket_create_failure_still_raises(settings: Settings) -> None:
    """create_bucket 失败必须抛 — 没 bucket 啥都干不了，必须 fail-fast。"""
    storage = ObjectStorage(settings)
    s3 = AsyncMock()
    s3.head_bucket.side_effect = ClientError({"Error": {"Code": "404"}}, "HeadBucket")
    s3.create_bucket.side_effect = ClientError(
        {"Error": {"Code": "AccessDenied", "Message": "no perms"}}, "CreateBucket"
    )
    _mock_s3_client(storage, s3)

    with pytest.raises(ClientError):
        await storage.ensure_bucket()


@pytest.mark.asyncio
async def test_external_bucket_needs_no_management_permissions(settings: Settings) -> None:
    settings = settings.model_copy(update={"s3_manage_bucket": False})
    storage = ObjectStorage(settings)
    s3 = AsyncMock()
    _mock_s3_client(storage, s3)

    await storage.ensure_bucket()

    s3.head_bucket.assert_not_awaited()
    s3.create_bucket.assert_not_awaited()
    s3.put_bucket_cors.assert_not_awaited()


@pytest.mark.asyncio
async def test_access_denied_does_not_trigger_bucket_creation(settings: Settings) -> None:
    storage = ObjectStorage(settings)
    s3 = AsyncMock()
    s3.head_bucket.side_effect = ClientError({"Error": {"Code": "403"}}, "HeadBucket")
    _mock_s3_client(storage, s3)

    with pytest.raises(ClientError):
        await storage.ensure_bucket()

    s3.create_bucket.assert_not_awaited()
    s3.put_bucket_cors.assert_not_awaited()
