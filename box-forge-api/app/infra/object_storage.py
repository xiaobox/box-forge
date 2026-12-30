"""S3 兼容对象存储客户端。同时支持 MinIO（开发）/ US3（生产）/ 任意 S3。

设计：
- presign 走常驻签名 client（纯本地 HMAC，无网络 IO，复用无 coroutine-safety）；
  真实 IO 方法（get/put/delete/list/head）维持 per-call client
- 给 worker 自己下载用的 presign（create_presigned_worker_download_url）按存储端点签，
  用 per-call client，不占常驻签名 client（那个绑的是公网端点）
- ensure_bucket 幂等：bucket 已存在不报错
- 预签名 URL 是纯本地计算，无真实网络 IO
"""

from __future__ import annotations

import asyncio
import time
from datetime import datetime
from typing import Any

import aioboto3
from botocore.client import Config

from app.settings import Settings

# 5 分钟 bucket:同一 asset 在同 5-min 窗口内返同一 presigned URL,让浏览器 Cache-Control
# 命中(无 Redis 时 fallback 为每次新签名,旧行为)。
# bucket 窗口 = 300s,URL expires_in 自动加 +300 缓冲覆盖整个窗口。
_PRESIGNED_BUCKET_SECONDS = 300
# 直链模式(media_direct_urls=True)用的长窗口分桶:6 天,让浏览器直连 US3 的 presigned
# URL 长期有效、少重签;sigv4 单次 presign 硬上限 7 天(604800s),留 1 天余量防
# expires_in 本身较大时溢出上限。
_DIRECT_BUCKET_SECONDS = 518_400
_SIGV4_MAX_EXPIRES = 604_800
_EXPECTED_PUT_BUCKET_CORS_UNSUPPORTED_CODES = {
    "DeleteBucketCorsErr",
    "NotImplemented",
    "NotSupported",
    "OperationNotSupported",
    "Unsupported",
}


def _is_expected_put_bucket_cors_unsupported(error_code: str) -> bool:
    return error_code in _EXPECTED_PUT_BUCKET_CORS_UNSUPPORTED_CODES


class ObjectTooLargeError(ValueError):
    """Object exceeds the caller's bounded-read limit."""


class ObjectStorage:
    def __init__(
        self,
        settings: Settings,
        *,
        url_cache: Any | None = None,
    ) -> None:
        """
        Args:
            settings: 应用配置。
            url_cache: 可选 Redis 异步客户端(支持 `get(key)` / `setex(key, ttl, value)`),
                用于 presigned URL 5-min bucket cache。`None` = 不缓存,每次新签名(老行为);
                测试 / dev / smoke 默认 None。生产由 main.py lifespan + worker startup
                注入。
        """
        self._settings = settings
        self._session = aioboto3.Session()
        self._url_cache = url_cache
        # 常驻签名 client:presign 是纯本地 HMAC(文件头注释),无网络 IO,
        # 复用无 coroutine-safety 问题;真实 IO 方法仍 per-call client。
        self._signing_client_cm: Any | None = None
        self._signing_client_instance: Any | None = None
        self._signing_client_lock = asyncio.Lock()

    def _client_kwargs(self, *, for_signing: bool = False) -> dict[str, Any]:
        # 签预签名 URL 时如果设了 s3_public_endpoint_url，用它（让浏览器/宿主机能直达）。
        # 实际 IO（ensure_bucket、put_object）用 s3_endpoint_url（容器内 DNS）。
        endpoint = self._settings.s3_endpoint_url
        if for_signing and self._settings.s3_public_endpoint_url:
            endpoint = self._settings.s3_public_endpoint_url
        return {
            "endpoint_url": endpoint,
            "aws_access_key_id": self._settings.s3_access_key,
            "aws_secret_access_key": self._settings.s3_secret_key.get_secret_value(),
            "region_name": self._settings.s3_region,
            "config": Config(
                signature_version="s3v4",
                s3={"addressing_style": "path" if self._settings.s3_use_path_style else "virtual"},
            ),
        }

    async def _signing_client(self) -> Any:
        """返回常驻的 aioboto3 s3 client（首次调用惰性 __aenter__，close() 时 __aexit__）。

        双重检查锁定防并发首调泄漏：首屏幕检查无锁（99% 路径 hit），初始化时加锁。
        """
        if self._signing_client_instance is None:
            async with self._signing_client_lock:
                if self._signing_client_instance is None:
                    self._signing_client_cm = self._session.client(
                        "s3", **self._client_kwargs(for_signing=True)
                    )
                    self._signing_client_instance = await self._signing_client_cm.__aenter__()
        return self._signing_client_instance

    @property
    def settings(self) -> Settings:
        """只读暴露配置，供 asset_card.derived_media_url 等装配层读 flag。"""
        return self._settings

    def public_object_url(self, key: str) -> str:
        """稳定公开 URL(public-read 对象用),纯拼接零 IO、无签名。

        path-style(默认,MinIO/US3):`{public_ep}/{bucket}/{key}`。
        virtual-host style(`s3_use_path_style=False`,纯 AWS S3):
        `{scheme}://{bucket}.{host}/{key}`。
        """
        ep = (self._settings.s3_public_endpoint_url or self._settings.s3_endpoint_url).rstrip("/")
        if self._settings.s3_use_path_style:
            return f"{ep}/{self._settings.s3_bucket}/{key}"
        scheme, _, host = ep.partition("://")
        return f"{scheme}://{self._settings.s3_bucket}.{host}/{key}"

    async def ensure_bucket(self) -> None:
        """自动管理模式只在明确缺桶时创建。外部管理模式无需桶级权限。"""
        if not self._settings.s3_manage_bucket:
            return

        from botocore.exceptions import ClientError

        from app.observability.logging import get_logger

        log = get_logger("box.object_storage")

        async with self._session.client("s3", **self._client_kwargs()) as s3:
            try:
                await s3.head_bucket(Bucket=self._settings.s3_bucket)
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") not in {
                    "404",
                    "NoSuchBucket",
                    "NotFound",
                }:
                    raise
                args: dict[str, Any] = {"Bucket": self._settings.s3_bucket}
                if self._settings.s3_region != "us-east-1":
                    args["CreateBucketConfiguration"] = {
                        "LocationConstraint": self._settings.s3_region
                    }
                await s3.create_bucket(**args)
            try:
                await s3.put_bucket_cors(
                    Bucket=self._settings.s3_bucket,
                    CORSConfiguration={
                        "CORSRules": [
                            {
                                "AllowedOrigins": self._settings.s3_cors_allowed_origins_list,
                                "AllowedMethods": ["GET", "PUT", "HEAD"],
                                "AllowedHeaders": ["*"],
                                "ExposeHeaders": ["ETag"],
                                "MaxAgeSeconds": 3600,
                            }
                        ]
                    },
                )
            except ClientError as exc:
                error_code = exc.response.get("Error", {}).get("Code", "")
                log_method = (
                    log.info
                    if _is_expected_put_bucket_cors_unsupported(error_code)
                    else log.warning
                )
                log_method(
                    "put_bucket_cors_failed",
                    bucket=self._settings.s3_bucket,
                    error_code=error_code,
                    hint=(
                        "S3 endpoint 可能不支持 PutBucketCors（如 UCloud US3）。"
                        "请在对象存储服务中设置桶跨域规则："
                        f"AllowedOrigins={self._settings.s3_cors_allowed_origins_list}"
                    ),
                )

    def _rewrite_to_proxy(self, url: str) -> str:
        """`s3_public_proxy_prefix` 非空时，把 `<public_endpoint>/<bucket>` 段替换为前缀。

        例:
          - 输入:   https://s3-hk.ufileos.com/box-forge-prod/foo.png?X-Amz-Signature=...
          - prefix: https://forge.example.org/objects
          - 输出:   https://forge.example.org/objects/foo.png?X-Amz-Signature=...

        签名 (`X-Amz-Signature`) 保持不动。上游 Caddy `/objects/*` 反代到 US3 时用
        `header_up Host s3-hk.ufileos.com` 把 Host 改回去——aws-sigv4 只签 `host` header,
        反代回原 host 即可校验通过。

        用途:让浏览器走同源 fetch(https://forge.example.org/objects/...) 绕过部分企业代理
        对跨域请求的 CORS 拦截(MITM HTTPS 后缓存了无 CORS header 的 img 响应)。
        """
        prefix = self._settings.s3_public_proxy_prefix
        if not prefix:
            return url
        bucket = self._settings.s3_bucket
        public_ep = self._settings.s3_public_endpoint_url or self._settings.s3_endpoint_url
        src = f"{public_ep.rstrip('/')}/{bucket}"
        if url.startswith(src + "/"):
            return prefix.rstrip("/") + url[len(src) :]
        return url

    def _cache_key(
        self,
        op: str,
        key: str,
        *,
        expires_in: int,
        extras: str = "",
        bucket_seconds: int = _PRESIGNED_BUCKET_SECONDS,
    ) -> str:
        """presigned URL Redis cache key,含 bucket 窗口。

        op:`get_object` / `put_object`。upload 时 extras 含 ContentType,
        避免同 key 不同 content_type 串 cache。expires_in 也必须纳入 key:
        Discover 会签短 URL(300+300s),Library/download 会签长 URL(3600+300s);
        两者串 cache 会让长会话拿到 10min URL 后按 30min staleTime 复用,最终过期 400。
        bucket_seconds 仅在非默认窗口(direct 长窗口)时纳入 key 前缀
        (`b{bucket_seconds}.{bucket}`),防止与默认 5 分钟窗口的 bucket 编号混用,
        否则窗口切换边界处两种模式会互相读到对方缓存的 URL(expires 语义不同)。
        默认窗口(bucket_seconds 省略/等于 _PRESIGNED_BUCKET_SECONDS)必须保留旧
        key 格式(`:b{bucket}`),保证 flag-off 部署时 Redis 缓存逐字节回滚不变
        (否则上线瞬间整批 presigned URL 缓存冷启动)。
        """
        bucket = int(time.time()) // bucket_seconds
        suffix = f":{extras}" if extras else ""
        bucket_seg = (
            f"b{bucket}"
            if bucket_seconds == _PRESIGNED_BUCKET_SECONDS
            else f"b{bucket_seconds}.{bucket}"
        )
        return (
            f"presigned:{op}:{self._settings.s3_bucket}:{key}:exp{expires_in}{suffix}:{bucket_seg}"
        )

    async def _maybe_cache_get(self, cache_key: str) -> str | None:
        if self._url_cache is None:
            return None
        try:
            v = await self._url_cache.get(cache_key)
        except Exception:
            return None  # cache 故障不阻塞主流程
        if v is None:
            return None
        return v.decode() if isinstance(v, bytes) else str(v)

    async def _maybe_cache_set(
        self, cache_key: str, url: str, *, ttl: int = _PRESIGNED_BUCKET_SECONDS
    ) -> None:
        if self._url_cache is None:
            return
        try:
            await self._url_cache.setex(cache_key, ttl, url)
        except Exception as exc:
            # 别用 print/raise;走 structlog logger 让运维能在 Loki 看到
            from app.observability.logging import get_logger

            get_logger("box.object_storage").debug(
                "presigned_url_cache_setex_failed",
                cache_key=cache_key,
                error=str(exc),
            )

    async def create_presigned_upload_url(
        self,
        key: str,
        content_type: str,
        expires_in: int = 3600,
    ) -> str:
        ck = self._cache_key("put_object", key, expires_in=expires_in, extras=content_type)
        if cached := await self._maybe_cache_get(ck):
            return cached
        s3 = await self._signing_client()
        url: Any = await s3.generate_presigned_url(
            ClientMethod="put_object",
            Params={
                "Bucket": self._settings.s3_bucket,
                "Key": key,
                "ContentType": content_type,
            },
            ExpiresIn=expires_in + _PRESIGNED_BUCKET_SECONDS,  # 多 +5min 覆盖整个窗口
        )
        rewritten = self._rewrite_to_proxy(str(url))
        await self._maybe_cache_set(ck, rewritten)
        return rewritten

    async def create_presigned_download_url(
        self,
        key: str,
        expires_in: int = 3600,
        *,
        for_upstream: bool = False,
    ) -> str:
        """生成 GET presigned URL。

        for_upstream=False + media_direct_urls=False (default,前端浏览器场景,经代理):
        走 Caddy proxy prefix 同源 fetch 避部分企业代理 CORS 拦截 (见 _rewrite_to_proxy 注释)。

        浏览器直连模式跳过代理地址改写，并使用较长的分桶窗口减少重复签名。

        for_upstream=True 时返回上游可访问的对象存储直链，不受浏览器代理设置影响。
        """
        direct = self._settings.media_direct_urls and not for_upstream
        bucket_seconds = _DIRECT_BUCKET_SECONDS if direct else _PRESIGNED_BUCKET_SECONDS
        cache_extras = "upstream" if for_upstream else ("direct" if direct else "")
        ck = self._cache_key(
            "get_object",
            key,
            expires_in=expires_in,
            extras=cache_extras,
            bucket_seconds=bucket_seconds,
        )
        if cached := await self._maybe_cache_get(ck):
            return cached
        s3 = await self._signing_client()
        url: Any = await s3.generate_presigned_url(
            ClientMethod="get_object",
            Params={
                "Bucket": self._settings.s3_bucket,
                "Key": key,
            },
            ExpiresIn=min(expires_in + bucket_seconds, _SIGV4_MAX_EXPIRES),
        )
        result = str(url) if (for_upstream or direct) else self._rewrite_to_proxy(str(url))
        await self._maybe_cache_set(ck, result, ttl=bucket_seconds)
        return result

    async def create_presigned_worker_download_url(self, key: str, expires_in: int = 3600) -> str:
        """生成给 worker 自己下载用的 GET presigned URL。

        按 `s3_endpoint_url` 签——也就是 worker 自己读写对象时用的端点（本地栈
        `http://minio:9000`，生产是内网端点），不改写成浏览器代理前缀。
        `create_presigned_download_url` 的三种地址都按公网端点签：那是给浏览器和上游
        模型回拉用的，worker 容器里不一定连得上（本地栈公网端点是 `http://localhost:9000`，
        容器里的 localhost 是它自己）。

        缓存键带 `worker` 后缀：预签名缓存 api 与 worker 共用一个 Redis，键里不含端点，
        不能和 `upstream` / `direct` / 默认三档串。
        """
        ck = self._cache_key("get_object", key, expires_in=expires_in, extras="worker")
        if cached := await self._maybe_cache_get(ck):
            return cached
        # 常驻签名 client 绑的是公网端点；这里按存储端点起一个 per-call client（签名仍是
        # 纯本地计算，不发请求）。
        async with self._session.client("s3", **self._client_kwargs()) as s3:
            url: Any = await s3.generate_presigned_url(
                ClientMethod="get_object",
                Params={
                    "Bucket": self._settings.s3_bucket,
                    "Key": key,
                },
                ExpiresIn=expires_in + _PRESIGNED_BUCKET_SECONDS,
            )
        result = str(url)
        await self._maybe_cache_set(ck, result)
        return result

    def rewrite_proxy_to_public(self, url: str) -> str:
        """将代理地址还原为已签名的对象存储直链，供上游模型下载视频。"""
        prefix = self._settings.s3_public_proxy_prefix
        if not prefix:
            return url
        public_ep = self._settings.s3_public_endpoint_url or self._settings.s3_endpoint_url
        bucket = self._settings.s3_bucket
        norm_prefix = prefix.rstrip("/")
        if url.startswith(norm_prefix + "/"):
            return f"{public_ep.rstrip('/')}/{bucket}" + url[len(norm_prefix) :]
        return url

    async def get_object_bytes(self, key: str, *, max_bytes: int | None = None) -> bytes:
        """直接读 bucket 里的 bytes。worker 把 input_asset 转 base64 给上游用。"""
        async with self._session.client("s3", **self._client_kwargs()) as s3:
            resp = await s3.get_object(Bucket=self._settings.s3_bucket, Key=key)
            body = resp["Body"]
            if max_bytes is None:
                data: bytes = await body.read()
                return data
            if max_bytes <= 0:
                body.close()
                raise ValueError("max_bytes must be positive")
            try:
                if resp.get("ContentLength", 0) > max_bytes:
                    raise ObjectTooLargeError("object exceeds bounded read limit")
                chunks = bytearray()
                while True:
                    chunk = await body.read(min(1024 * 1024, max_bytes + 1 - len(chunks)))
                    if not chunk:
                        return bytes(chunks)
                    chunks.extend(chunk)
                    if len(chunks) > max_bytes:
                        raise ObjectTooLargeError("object exceeds bounded read limit")
            finally:
                body.close()

    async def put_object_bytes(
        self,
        key: str,
        data: bytes,
        content_type: str,
        *,
        cache_control: str | None = None,
        acl: str | None = None,
    ) -> None:
        """直接 put bytes 到 bucket。worker 上传 generation 产物用。

        cache_control / acl 为 None 时不下发对应 kwarg(保持现状,MinIO/US3 用默认值)；
        派生图(thumb/card)直链模式下可传 `cache_control="public, max-age=..., immutable"`
        + `acl="public-read"` 让对象一落地就是稳定公开可读的 immutable 资源。
        """
        kwargs: dict[str, Any] = {
            "Bucket": self._settings.s3_bucket,
            "Key": key,
            "Body": data,
            "ContentType": content_type,
        }
        if cache_control:
            kwargs["CacheControl"] = cache_control
        if acl:
            kwargs["ACL"] = acl
        async with self._session.client("s3", **self._client_kwargs()) as s3:
            await s3.put_object(**kwargs)

    async def set_object_public_read(self, key: str) -> None:
        """存量派生图 backfill 用:给已存在对象补 public-read ACL,内容/元数据不动。

        `media_derived_public_read=True` 上线前对已存在的 thumb/card 对象跑一遍,让它们
        补上 public-read ACL 变成稳定直链;新产物走 put_object_bytes(acl="public-read")
        一步到位不需要这个方法。

        用 put_object_acl 而非 copy_object 自拷贝——AWS S3 拒绝"不改元数据的自
        拷贝"(ACL-only self-copy 是非法请求),会让 backfill 对每个对象都失败;
        put_object_acl 是修改既有对象 ACL 的规范原语,MinIO / US3 等 S3 兼容
        存储同样支持。
        """
        async with self._session.client("s3", **self._client_kwargs()) as s3:
            await s3.put_object_acl(
                Bucket=self._settings.s3_bucket,
                Key=key,
                ACL="public-read",
            )

    async def copy_object(self, source_key: str, target_key: str) -> None:
        """同桶服务端复制：字节不经本进程（画布模版的示例文件，第 4 批 spec §5.3）。

        S3 CopyObject 默认 MetadataDirective=COPY，Content-Type 等元数据随对象复制；
        源不存在时抛 botocore ClientError，由调用方整次失败处理。"""
        bucket = self._settings.s3_bucket
        async with self._session.client("s3", **self._client_kwargs()) as s3:
            await s3.copy_object(
                Bucket=bucket,
                Key=target_key,
                CopySource={"Bucket": bucket, "Key": source_key},
            )

    async def delete_object(self, key: str) -> None:
        """删除指定 key。对不存在的 key 静默成功（S3 / MinIO / US3 协议一致返 204）。"""
        async with self._session.client("s3", **self._client_kwargs()) as s3:
            await s3.delete_object(Bucket=self._settings.s3_bucket, Key=key)

    async def list_objects(self, prefix: str) -> list[tuple[str, datetime]]:
        """列 prefix 下所有对象，返回 (key, last_modified)。分页（list_objects_v2）。

        清理 cron 用——内部工具低量，全前缀扫描可接受。
        """
        out: list[tuple[str, datetime]] = []
        async with self._session.client("s3", **self._client_kwargs()) as s3:
            paginator = s3.get_paginator("list_objects_v2")
            async for page in paginator.paginate(Bucket=self._settings.s3_bucket, Prefix=prefix):
                for obj in page.get("Contents", []):
                    out.append((obj["Key"], obj["LastModified"]))
        return out

    async def head_object(self, key: str) -> bool:
        """检查 object 存在；不存在返 False（仅 404/NoSuchKey/NotFound）；其他错误抛。

        接口约定 §4.5 orphan
        scan 用：DB 有 row 但 storage 没对象 → 软删。其他错误（auth / network）
        不能误判为缺失，必须抛上层。

        NoSuchBucket 必须抛：它是配置错误（env 桶名写错 / region 迁移后新桶
        未建），不是对象缺失——若归入 False，orphan 扫描会对每条 asset 得
        「缺失」然后把全库软删，Library / 发现页瞬间清空。
        """
        from botocore.exceptions import ClientError

        async with self._session.client("s3", **self._client_kwargs()) as s3:
            try:
                await s3.head_object(Bucket=self._settings.s3_bucket, Key=key)
                return True
            except ClientError as exc:
                code = exc.response.get("Error", {}).get("Code", "")
                if code in ("404", "NoSuchKey", "NotFound"):
                    return False
                raise

    async def close(self) -> None:
        """释放常驻签名 client；ensure_bucket / get_object 等 IO 方法仍用 per-call client。"""
        if self._signing_client_cm is not None:
            await self._signing_client_cm.__aexit__(None, None, None)
            self._signing_client_cm = None
            self._signing_client_instance = None
