"""S3 / MinIO / US3 客户端测试。

ensure_bucket / put_object 之类涉及真实 IO 的方法不在此处单测——靠 Task 19 集成验证。
本文件只覆盖纯计算的预签名 URL 生成。
"""

from __future__ import annotations

from urllib.parse import urlparse

import pytest

from app.infra.object_storage import ObjectStorage
from app.settings import Settings


@pytest.fixture
def settings(monkeypatch: pytest.MonkeyPatch) -> Settings:
    monkeypatch.setenv("BOX_FORGE_DATABASE_URL", "postgresql+asyncpg://u:p@h/d")
    monkeypatch.setenv("BOX_FORGE_REDIS_URL", "redis://h:6379/0")
    monkeypatch.setenv("BOX_FORGE_JWT_SECRET", "test-secret-32chars-min-aaaaaaaa")
    monkeypatch.setenv("BOX_FORGE_S3_ENDPOINT_URL", "http://minio:9000")
    monkeypatch.setenv("BOX_FORGE_S3_BUCKET", "box-forge-test")
    return Settings()


@pytest.mark.asyncio
async def test_create_presigned_upload_url_targets_endpoint_and_bucket(
    settings: Settings,
) -> None:
    storage = ObjectStorage(settings)
    try:
        url = await storage.create_presigned_upload_url(
            key="uploads/abc.png", content_type="image/png", expires_in=300
        )
    finally:
        await storage.close()

    assert url.startswith("http://minio:9000/")
    assert "box-forge-test" in url
    assert "uploads/abc.png" in url
    assert "X-Amz-Signature" in url
    # ObjectStorage 内部多加 _PRESIGNED_BUCKET_SECONDS(300)缓冲覆盖 cache 窗口
    # → 实际 URL 有效期 = caller 的 300 + 300 = 600
    assert "X-Amz-Expires=600" in url


@pytest.mark.asyncio
async def test_create_presigned_download_url_targets_endpoint_and_bucket(
    settings: Settings,
) -> None:
    storage = ObjectStorage(settings)
    try:
        url = await storage.create_presigned_download_url(key="outputs/xyz.mp4", expires_in=600)
    finally:
        await storage.close()

    assert url.startswith("http://minio:9000/")
    assert "box-forge-test" in url
    assert "outputs/xyz.mp4" in url
    assert "X-Amz-Signature" in url


@pytest.mark.asyncio
async def test_presigned_url_rewritten_to_proxy_prefix_when_set(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """开启 s3_public_proxy_prefix 时,presigned URL 的 host+bucket 段被换成本前缀。

    目的:让浏览器走同源 fetch 绕过公司代理对跨域的 CORS 拦截(使用说明 §7.2)。
    签名保留;Caddy `/objects/*` 反代 US3 时用 `header_up Host` 把 Host 改回原域名,
    aws-sigv4 校验通过(只签 host header)。
    """
    monkeypatch.setenv("BOX_FORGE_DATABASE_URL", "postgresql+asyncpg://u:p@h/d")
    monkeypatch.setenv("BOX_FORGE_REDIS_URL", "redis://h:6379/0")
    monkeypatch.setenv("BOX_FORGE_JWT_SECRET", "test-secret-32chars-min-aaaaaaaa")
    monkeypatch.setenv("BOX_FORGE_S3_ENDPOINT_URL", "http://internal.s3-hk.ufileos.com")
    monkeypatch.setenv("BOX_FORGE_S3_PUBLIC_ENDPOINT_URL", "https://s3-hk.ufileos.com")
    monkeypatch.setenv("BOX_FORGE_S3_BUCKET", "box-forge-prod")
    monkeypatch.setenv("BOX_FORGE_S3_PUBLIC_PROXY_PREFIX", "https://forge.example.org/objects")
    settings = Settings()

    storage = ObjectStorage(settings)
    try:
        download = await storage.create_presigned_download_url(
            key="outputs/abc/0.png", expires_in=300
        )
        upload = await storage.create_presigned_upload_url(
            key="uploads/foo.png", content_type="image/png", expires_in=300
        )
    finally:
        await storage.close()

    # host+bucket 段被替换成同源 /objects 前缀
    assert download.startswith("https://forge.example.org/objects/outputs/abc/0.png?")
    assert upload.startswith("https://forge.example.org/objects/uploads/foo.png?")
    # 关键:原 host 和 bucket 都不在 URL 里(浏览器看不到 s3-hk)
    assert "s3-hk.ufileos.com" not in download
    assert "box-forge-prod" not in download
    # 签名保留(Caddy 用 header_up Host 反代时这条仍能验证)
    assert "X-Amz-Signature=" in download
    assert "X-Amz-Signature=" in upload


@pytest.mark.asyncio
async def test_presigned_download_url_for_upstream_skips_proxy(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """for_upstream=True 时使用对象存储直链。"""
    monkeypatch.setenv("BOX_FORGE_DATABASE_URL", "postgresql+asyncpg://u:p@h/d")
    monkeypatch.setenv("BOX_FORGE_REDIS_URL", "redis://h:6379/0")
    monkeypatch.setenv("BOX_FORGE_JWT_SECRET", "test-secret-32chars-min-aaaaaaaa")
    monkeypatch.setenv("BOX_FORGE_S3_ENDPOINT_URL", "http://internal.s3-hk.ufileos.com")
    monkeypatch.setenv("BOX_FORGE_S3_PUBLIC_ENDPOINT_URL", "https://s3-hk.ufileos.com")
    monkeypatch.setenv("BOX_FORGE_S3_BUCKET", "box-forge-prod")
    monkeypatch.setenv("BOX_FORGE_S3_PUBLIC_PROXY_PREFIX", "https://forge.example.org/objects")
    settings = Settings()
    storage = ObjectStorage(settings)
    try:
        browser_url = await storage.create_presigned_download_url(
            key="uploads/x.mp4", expires_in=300
        )
        upstream_url = await storage.create_presigned_download_url(
            key="uploads/x.mp4", expires_in=300, for_upstream=True
        )
    finally:
        await storage.close()
    # 浏览器版走 Caddy 反代;upstream 版走 US3 公网
    assert browser_url.startswith("https://forge.example.org/objects/")
    assert upstream_url.startswith("https://s3-hk.ufileos.com/box-forge-prod/")
    # 都带签名
    assert "X-Amz-Signature=" in browser_url
    assert "X-Amz-Signature=" in upstream_url


def test_rewrite_proxy_to_public_reverses_rewrite(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """rewrite_proxy_to_public 是 _rewrite_to_proxy 的反向操作:
    worker 透传 params.video_list[i].video_url 给上游前调一次,避带宽瓶颈。"""
    monkeypatch.setenv("BOX_FORGE_DATABASE_URL", "postgresql+asyncpg://u:p@h/d")
    monkeypatch.setenv("BOX_FORGE_REDIS_URL", "redis://h:6379/0")
    monkeypatch.setenv("BOX_FORGE_JWT_SECRET", "test-secret-32chars-min-aaaaaaaa")
    monkeypatch.setenv("BOX_FORGE_S3_ENDPOINT_URL", "http://internal.s3-hk.ufileos.com")
    monkeypatch.setenv("BOX_FORGE_S3_PUBLIC_ENDPOINT_URL", "https://s3-hk.ufileos.com")
    monkeypatch.setenv("BOX_FORGE_S3_BUCKET", "box-forge-prod")
    monkeypatch.setenv("BOX_FORGE_S3_PUBLIC_PROXY_PREFIX", "https://forge.example.org/objects")
    settings = Settings()
    storage = ObjectStorage(settings)
    # Caddy proxy URL → US3 公网 URL
    proxy_url = "https://forge.example.org/objects/uploads/x.mp4?X-Amz-Signature=abc"
    public_url = storage.rewrite_proxy_to_public(proxy_url)
    assert (
        public_url == "https://s3-hk.ufileos.com/box-forge-prod/uploads/x.mp4?X-Amz-Signature=abc"
    )
    # 已经是公网 URL 时 no-op
    assert storage.rewrite_proxy_to_public(public_url) == public_url
    # 无 proxy prefix 配置时返原值
    monkeypatch.delenv("BOX_FORGE_S3_PUBLIC_PROXY_PREFIX")
    settings2 = Settings()
    storage2 = ObjectStorage(settings2)
    assert storage2.rewrite_proxy_to_public(proxy_url) == proxy_url


@pytest.mark.asyncio
async def test_presigned_url_unchanged_when_proxy_prefix_empty(
    settings: Settings,
) -> None:
    """`s3_public_proxy_prefix` 留空(默认) → 不重写,行为同旧版。"""
    storage = ObjectStorage(settings)
    try:
        url = await storage.create_presigned_download_url(key="outputs/x.mp4", expires_in=60)
    finally:
        await storage.close()

    assert url.startswith("http://minio:9000/")
    assert "/box-forge-test/outputs/x.mp4" in url


class _FakeRedis:
    """ObjectStorage url_cache 的最小 stub:dict 模拟 get/setex,记录调用次数便于断言。"""

    def __init__(self) -> None:
        self.store: dict[str, str] = {}
        self.get_calls = 0
        self.setex_calls = 0

    async def get(self, key: str) -> str | None:
        self.get_calls += 1
        return self.store.get(key)

    async def setex(self, key: str, ttl: int, value: str) -> None:
        self.setex_calls += 1
        self.store[key] = value


@pytest.mark.asyncio
async def test_presigned_url_cache_hits_within_5min_window(
    settings: Settings,
) -> None:
    """注入 url_cache 后,同一 key 同一 5-min bucket 应只签一次,后续读 cache。

    目的:让浏览器侧 `Cache-Control: public, max-age=3600` 真能命中
    (presigned URL 跨请求保持稳定才能让 cache key 不变)。
    """
    cache = _FakeRedis()
    storage = ObjectStorage(settings, url_cache=cache)
    try:
        u1 = await storage.create_presigned_download_url(key="outputs/x.mp4", expires_in=60)
        u2 = await storage.create_presigned_download_url(key="outputs/x.mp4", expires_in=60)
    finally:
        await storage.close()

    assert u1 == u2  # 同一窗口必须返同一 URL,浏览器 cache 才能命中
    assert cache.get_calls == 2  # 两次都查了 cache
    assert cache.setex_calls == 1  # 但只签了一次 + 写了一次 cache


@pytest.mark.asyncio
async def test_presigned_url_cache_separates_different_ttls(
    settings: Settings,
) -> None:
    """同一 object 的短 TTL 与长 TTL 不能串 cache。

    回归:Discover 先签 300s(实际 600s)后,Library `/download-url` 签 3600s
    曾命中同一个 Redis key,导致前端拿到 10min URL 却按 30min 缓存复用。
    """
    cache = _FakeRedis()
    storage = ObjectStorage(settings, url_cache=cache)
    try:
        short = await storage.create_presigned_download_url(
            key="outputs/shared/0.png", expires_in=300
        )
        long = await storage.create_presigned_download_url(
            key="outputs/shared/0.png", expires_in=3600
        )
    finally:
        await storage.close()

    assert "X-Amz-Expires=600" in short
    assert "X-Amz-Expires=3900" in long
    assert short != long
    assert cache.setex_calls == 2


@pytest.mark.asyncio
async def test_presigned_url_cache_failure_falls_back_to_signing(
    settings: Settings,
) -> None:
    """Redis 故障时不应阻塞 presigned URL 生成,fallback 到每次新签名。"""

    class _BrokenCache:
        async def get(self, _key: str) -> None:
            raise RuntimeError("redis down")

        async def setex(self, *_args: object, **_kwargs: object) -> None:
            raise RuntimeError("redis down")

    storage = ObjectStorage(settings, url_cache=_BrokenCache())
    try:
        url = await storage.create_presigned_download_url(key="outputs/x.mp4", expires_in=60)
    finally:
        await storage.close()

    # cache 挂了也照常返一个合法 URL
    assert url.startswith("http://minio:9000/")
    assert "X-Amz-Signature" in url


def _local_stack_settings(monkeypatch: pytest.MonkeyPatch) -> Settings:
    """本地 docker 栈的形状：容器内端点 minio:9000，给浏览器的公网端点 localhost:9000。"""
    monkeypatch.setenv("BOX_FORGE_DATABASE_URL", "postgresql+asyncpg://u:p@h/d")
    monkeypatch.setenv("BOX_FORGE_REDIS_URL", "redis://h:6379/0")
    monkeypatch.setenv("BOX_FORGE_JWT_SECRET", "test-secret-32chars-min-aaaaaaaa")
    monkeypatch.setenv("BOX_FORGE_S3_ENDPOINT_URL", "http://minio:9000")
    monkeypatch.setenv("BOX_FORGE_S3_PUBLIC_ENDPOINT_URL", "http://localhost:9000")
    monkeypatch.setenv("BOX_FORGE_S3_BUCKET", "box-forge")
    monkeypatch.setenv("BOX_FORGE_S3_PUBLIC_PROXY_PREFIX", "https://media.example/objects")
    return Settings()


@pytest.mark.asyncio
async def test_worker_download_url_is_signed_for_the_storage_endpoint(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """worker 自己下载用的地址按 s3_endpoint_url 签：worker 容器里连不上公网端点
    （本地栈是 localhost:9000），也不该绕浏览器的代理前缀。"""
    storage = ObjectStorage(_local_stack_settings(monkeypatch))
    try:
        url = await storage.create_presigned_worker_download_url(
            key="uploads/u/clip.mp4", expires_in=300
        )
    finally:
        await storage.close()

    parsed = urlparse(url)
    assert (parsed.scheme, parsed.netloc) == ("http", "minio:9000")
    assert parsed.path == "/box-forge/uploads/u/clip.mp4"
    assert "X-Amz-Signature=" in url
    assert "X-Amz-Expires=600" in url
    assert "localhost" not in url
    assert "media.example" not in url


@pytest.mark.asyncio
async def test_worker_download_url_has_its_own_cache_entry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """预签名缓存 api 与 worker 共用、键里不含端点：worker 这一档必须有自己的后缀，
    否则会读到按公网端点签的那一份（或者反过来把内部地址交给上游 / 浏览器）。"""
    cache = _FakeRedis()
    storage = ObjectStorage(_local_stack_settings(monkeypatch), url_cache=cache)
    key = "uploads/u/clip.mp4"
    try:
        upstream = await storage.create_presigned_download_url(
            key=key, expires_in=300, for_upstream=True
        )
        browser = await storage.create_presigned_download_url(key=key, expires_in=300)
        worker = await storage.create_presigned_worker_download_url(key=key, expires_in=300)
        worker_again = await storage.create_presigned_worker_download_url(key=key, expires_in=300)
        upstream_again = await storage.create_presigned_download_url(
            key=key, expires_in=300, for_upstream=True
        )
    finally:
        await storage.close()

    assert urlparse(upstream).netloc == "localhost:9000"
    assert browser.startswith("https://media.example/objects/")
    assert urlparse(worker).netloc == "minio:9000"
    assert worker_again == worker
    assert upstream_again == upstream
    assert cache.setex_calls == 3
    worker_keys = [k for k, v in cache.store.items() if v == worker]
    upstream_keys = [k for k, v in cache.store.items() if v == upstream]
    assert len(cache.store) == 3
    assert len(worker_keys) == 1 and ":worker:" in worker_keys[0]
    assert len(upstream_keys) == 1 and ":upstream:" in upstream_keys[0]


@pytest.mark.asyncio
@pytest.mark.parametrize("length", [None, 6, 100])
async def test_bounded_read_rejects_oversize_and_closes_body(settings, length) -> None:
    from contextlib import asynccontextmanager
    from unittest.mock import AsyncMock, Mock

    from app.infra.object_storage import ObjectTooLargeError

    payload = bytearray(b"abcdef")

    async def read(amount):
        result = bytes(payload[:amount])
        del payload[:amount]
        return result

    body = Mock(read=AsyncMock(side_effect=read))
    response = {"Body": body}
    if length is not None:
        response["ContentLength"] = length
    client = Mock(get_object=AsyncMock(return_value=response))

    @asynccontextmanager
    async def context(*args, **kwargs):
        yield client

    storage = ObjectStorage(settings)
    storage._session = Mock(client=context)
    with pytest.raises(ObjectTooLargeError):
        await storage.get_object_bytes("video.mp4", max_bytes=5)
    body.close.assert_called_once()
    if length is not None:
        body.read.assert_not_awaited()
    else:
        body.read.assert_awaited_once_with(6)


@pytest.mark.asyncio
async def test_bounded_read_accepts_exact_size_and_handles_short_reads(settings) -> None:
    from contextlib import asynccontextmanager
    from unittest.mock import AsyncMock, Mock

    body = Mock(read=AsyncMock(side_effect=[b"ab", b"c", b""]))
    client = Mock(get_object=AsyncMock(return_value={"Body": body, "ContentLength": 3}))

    @asynccontextmanager
    async def context(*args, **kwargs):
        yield client

    storage = ObjectStorage(settings)
    storage._session = Mock(client=context)
    assert await storage.get_object_bytes("video.mp4", max_bytes=3) == b"abc"
    body.close.assert_called_once()
