"""发现页混合检索:文档拼装 + 可配置网关 embeddings 调用。spec M3。"""

from __future__ import annotations

from typing import Any

import httpx

from app.services.auto_tag_service import TRANSIENT_HTTP_4XX
from app.settings import Settings

# 上游单次 embeddings 请求的实用批量上限(mirror auto_tag_service 的分批范式),
# 顺序保持——切批只影响 HTTP 请求数,不改变结果与输入的一一对应关系。
EMBED_BATCH_SIZE = 16


class EmbedRejected(Exception):  # noqa: N818
    """网关判定 embeddings 请求本身不合法(4xx),永久失败、重试无意义。

    与瞬时错误(httpx.HTTPError/网络抖动/5xx)不同,同 auto_tag_service.
    AutoTagUpstreamRejected 的处理方式——调用方应把它当终态而非重试信号。
    """

    def __init__(self, status_code: int, body: str) -> None:
        self.status_code = status_code
        self.body = body
        super().__init__(f"embeddings rejected ({status_code}): {body}")


def build_document(caption: str | None, keywords: list[str], tags: list[str], prompt: str) -> str:
    """拼装喂给 embedding 模型的检索文档:caption · 关键词 · 标签 · prompt 首 200 字。

    各段之间用「;」分隔;任一段为空则跳过(不留空段/多余分隔符)。
    """
    parts: list[str] = []
    if caption:
        parts.append(caption)
    if keywords:
        parts.append(" ".join(keywords))
    if tags:
        parts.append(" ".join(tags))
    prompt_snippet = (prompt or "")[:200]
    if prompt_snippet:
        parts.append(prompt_snippet)
    return "；".join(parts)


async def _post_embeddings(
    client: httpx.AsyncClient, settings: Settings, texts: list[str]
) -> httpx.Response:
    return await client.post(
        f"{settings.discovery_base_url}/embeddings",
        headers=settings.discovery_headers,
        json={
            "model": settings.auto_tag_embedding_model,
            "input": texts,
            "dimensions": settings.auto_tag_embedding_dims,
        },
    )


async def _embed_batch(settings: Settings, texts: list[str]) -> list[list[float]]:
    # 空串要变成 None:httpx 会把 proxy="" 当作一个真实代理地址去解析(同
    # app/services/auto_tag_service.chat_completion / factory.py 的 "" → None 处理)。
    async with httpx.AsyncClient(timeout=30.0, proxy=settings.discovery_proxy) as client:
        last_exc: Exception | None = None
        for _attempt in (1, 2):  # 5xx/408/429/网络瞬时故障至多重试一次;其余 4xx 永久失败不重试
            try:
                resp = await _post_embeddings(client, settings, texts)
                if 400 <= resp.status_code < 500 and resp.status_code not in TRANSIENT_HTTP_4XX:
                    raise EmbedRejected(resp.status_code, resp.text[:300])
                resp.raise_for_status()
            except EmbedRejected:
                raise
            except httpx.HTTPError as exc:
                last_exc = exc
                continue
            data: list[dict[str, Any]] = resp.json()["data"]
            ordered = sorted(data, key=lambda item: item["index"])
            return [item["embedding"] for item in ordered]
        raise last_exc  # type: ignore[misc]


async def embed_texts(settings: Settings, texts: list[str]) -> list[list[float]]:
    """把 texts 按 `EMBED_BATCH_SIZE` 切批调用网关 embeddings,顺序与输入一一对应。"""
    if not texts:
        return []
    out: list[list[float]] = []
    for i in range(0, len(texts), EMBED_BATCH_SIZE):
        batch = texts[i : i + EMBED_BATCH_SIZE]
        out.extend(await _embed_batch(settings, batch))
    return out


async def embed_query(settings: Settings, q: str) -> list[float]:
    """单条查询向量化(发现页搜索框输入),复用 `embed_texts` 的重试/切批逻辑。"""
    result = await embed_texts(settings, [q])
    return result[0]
