"""飞书自定义机器人告警 helper。

设计：
- 单一公开函数 send_feishu_alert，纯参数无单例
- HMAC-SHA256 签名（飞书自定义机器人「签名校验」安全设置）
- httpx async POST，5s 超时
- 失败结构化 log warn，绝不向上抛——告警不能拖累业务路径
- webhook URL 空时静默 no-op，便于本地 / staging 关掉
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import time
from collections.abc import Mapping
from typing import Any

import httpx

from app.observability.logging import get_logger
from app.settings import Settings

logger = get_logger(__name__)


def _calc_sign(*, timestamp: int, secret: str) -> str:
    """飞书签名算法：HMAC-SHA256(key=f"{timestamp}\\n{secret}", msg=b"")，base64 编码返回。"""
    string_to_sign = f"{timestamp}\n{secret}"
    hmac_code = hmac.new(string_to_sign.encode("utf-8"), b"", digestmod=hashlib.sha256).digest()
    return base64.b64encode(hmac_code).decode("utf-8")


def _format_text(*, level: str, title: str, body: str) -> str:
    return f"🚨 [{level}] {title}\n─────────────────────────────────\n{body}"


def _secret_value(value: Any) -> str:
    if hasattr(value, "get_secret_value"):
        return str(value.get_secret_value())
    return str(value or "")


async def send_feishu_interactive_card(
    *,
    card: Mapping[str, Any],
    webhook_url: Any,
    webhook_secret: Any = "",
    http_client: httpx.AsyncClient | None = None,
) -> None:
    """Send a Feishu custom-bot interactive card. Failure is non-blocking."""
    payload: dict[str, Any] = {
        "msg_type": "interactive",
        "card": dict(card),
    }

    await _post_feishu_payload(
        payload=payload,
        webhook_url=webhook_url,
        webhook_secret=webhook_secret,
        http_client=http_client,
        success_event="feishu_card_sent",
        failure_event="feishu_card_failed",
    )


async def _post_feishu_payload(
    *,
    payload: dict[str, Any],
    webhook_url: Any,
    webhook_secret: Any = "",
    http_client: httpx.AsyncClient | None = None,
    success_event: str,
    failure_event: str,
    log_fields: Mapping[str, Any] | None = None,
) -> None:
    url = _secret_value(webhook_url)
    if not url:
        return

    secret = _secret_value(webhook_secret)
    if secret:
        ts = int(time.time())
        payload["timestamp"] = str(ts)
        payload["sign"] = _calc_sign(timestamp=ts, secret=secret)

    owns_client = http_client is None
    client = http_client or httpx.AsyncClient(timeout=5.0)
    fields = dict(log_fields or {})
    try:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()
        logger.info(success_event, response_code=resp.status_code, **fields)
    except httpx.HTTPStatusError as exc:
        logger.warning(
            failure_event,
            error_type=type(exc).__name__,
            status_code=exc.response.status_code,
            **fields,
        )
    except Exception as exc:
        logger.warning(
            failure_event,
            error_type=type(exc).__name__,
            error=str(exc),
            **fields,
        )
    finally:
        if owns_client:
            await client.aclose()


async def send_feishu_alert(
    *,
    level: str,
    title: str,
    body: str,
    settings: Settings,
    http_client: httpx.AsyncClient | None = None,
) -> None:
    """非阻塞写飞书机器人 webhook。失败不抛。

    Args:
        level: "P0" | "P1" | "P2" | "P3"
        title: 告警一句话标题
        body: 告警详情（支持多行）
        settings: 包含 feishu_alert_webhook_url / feishu_alert_webhook_secret
        http_client: 可选注入；缺省时每次新建（生产场景告警低频，开销可忽略）
    """
    payload: dict[str, Any] = {
        "msg_type": "text",
        "content": {"text": _format_text(level=level, title=title, body=body)},
    }
    await _post_feishu_payload(
        payload=payload,
        webhook_url=settings.feishu_alert_webhook_url,
        webhook_secret=settings.feishu_alert_webhook_secret,
        http_client=http_client,
        success_event="feishu_alert_sent",
        failure_event="feishu_alert_failed",
        log_fields={"level": level, "title": title},
    )
