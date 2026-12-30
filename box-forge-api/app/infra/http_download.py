"""HTTP 下载 helper。worker 拉上游视频/图片 URL 到 bytes 再 put_object。"""

from __future__ import annotations

import asyncio
from urllib.parse import urlparse

import httpx

# 为高分辨率视频预留足够空间。完整文件会读入内存，应避免无限制放宽上限。
DEFAULT_MAX_BYTES = 256 * 1024 * 1024
_RETRYABLE_EXC = (
    httpx.ReadTimeout,
    httpx.ConnectTimeout,
    httpx.ConnectError,
    httpx.ReadError,
    httpx.RemoteProtocolError,
)


async def download_url_to_bytes(
    url: str,
    *,
    timeout: float | None = None,  # noqa: ASYNC109
    max_bytes: int | None = DEFAULT_MAX_BYTES,
    retries: int = 4,
    retry_backoff: float = 1.0,
) -> bytes:
    """GET url,返回完整 bytes。

    连接、写入和连接池超时取 10 秒。大文件读取允许较长等待，可用 timeout 覆盖。

    重试:仅 ReadTimeout / ConnectTimeout / ConnectError / ReadError /
    RemoteProtocolError 走 retries 次指数退避;
    4xx/5xx 立即抛(httpx.HTTPStatusError 不重试,避免重复花上游钱)。失败抛同
    类型异常但 message 重写为 `{ExcName} on {host}: {repr(orig)}`——
    httpx.ReadTimeout 的 str 为空,不重写 Loki 里就是 `error: ""`。
    """
    if timeout is None:
        timeouts = httpx.Timeout(connect=10.0, read=120.0, write=10.0, pool=10.0)
    else:
        timeouts = httpx.Timeout(connect=10.0, read=timeout, write=10.0, pool=10.0)

    host = urlparse(url).hostname or "?"
    attempt = 0
    last_exc: BaseException | None = None
    while attempt <= retries:
        try:
            return await _download_once(url, timeouts=timeouts, max_bytes=max_bytes)
        except _RETRYABLE_EXC as exc:
            last_exc = exc
            attempt += 1
            if attempt > retries:
                break
            await asyncio.sleep(retry_backoff * (2 ** (attempt - 1)))

    assert last_exc is not None
    raise type(last_exc)(f"{type(last_exc).__name__} on {host}: {last_exc!r}")


async def _download_once(url: str, *, timeouts: httpx.Timeout, max_bytes: int | None) -> bytes:
    chunks: list[bytes] = []
    received = 0
    # Provider result URLs should be downloaded directly. Ambient HTTP(S)_PROXY
    # is used for a few login/network edge cases in local dev, but a stale
    # host proxy makes generated-result persistence fail after the model already
    # succeeded.
    async with httpx.AsyncClient(timeout=timeouts, trust_env=False) as http:
        async with http.stream("GET", url) as resp:
            resp.raise_for_status()
            async for chunk in resp.aiter_bytes():
                received += len(chunk)
                if max_bytes is not None and received > max_bytes:
                    raise ValueError(f"response too large: > {max_bytes} bytes")
                chunks.append(chunk)
    return b"".join(chunks)
