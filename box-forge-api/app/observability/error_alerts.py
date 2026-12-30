"""High-signal Feishu alerts for production errors.

This module intentionally alerts on terminal / user-visible failures, not every
warning log. The in-process throttle keeps repeated failures from flooding the
Feishu group while still surfacing the first occurrence quickly.
"""

from __future__ import annotations

import re
import time
from typing import Any

from fastapi import Request

from app.infra.db import is_transient_db_disconnect
from app.models import User
from app.observability.feishu_alerter import send_feishu_alert
from app.observability.generation_alert_context import (
    alert_text_bytes,
    format_generation_alert_context,
    format_generation_asset_links,
    truncate_alert_text,
)
from app.observability.logging import get_logger
from app.providers.exceptions import (
    CONTENT_FILTERED,
    EMPTY_OUTPUT,
    INTERNAL,
    INVALID_REQUEST,
    RATE_LIMITED,
    UPSTREAM_UNAVAILABLE,
)
from app.schemas.logs import FrontendLogIn
from app.settings import Settings

logger = get_logger(__name__)

DEFAULT_ERROR_ALERT_COOLDOWN_SECONDS = 900
_last_error_alert: dict[str, float] = {}
_UUID_PATH_SEGMENT_RE = re.compile(
    r"/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}(?=/|$)"
)


def _truncate(value: str, limit: int) -> str:
    if len(value) <= limit:
        return value
    return value[: limit - 3] + "..."


def _should_send_error_alert(
    key: str,
    *,
    cooldown: float = DEFAULT_ERROR_ALERT_COOLDOWN_SECONDS,
) -> bool:
    now = time.monotonic()
    last = _last_error_alert.get(key)
    if last is not None and now - last < cooldown:
        return False
    _last_error_alert[key] = now
    return True


def _dedupe_path(path: str) -> str:
    return _UUID_PATH_SEGMENT_RE.sub("/{uuid}", path)


async def send_error_alert(
    *,
    level: str,
    title: str,
    body: str,
    settings: Settings,
    dedupe_key: str,
    cooldown: float = DEFAULT_ERROR_ALERT_COOLDOWN_SECONDS,
) -> None:
    """Send one throttled Feishu alert for an error-class event."""
    if not _should_send_error_alert(dedupe_key, cooldown=cooldown):
        logger.info("error_alert_suppressed", level=level, title=title, dedupe_key=dedupe_key)
        return

    await send_feishu_alert(
        level=level,
        title=title,
        body=body,
        settings=settings,
    )


async def alert_api_exception(*, request: Request, exc: Exception, settings: Settings) -> None:
    path = request.url.path
    query = request.url.query
    body = "\n".join(
        [
            f"method={request.method}",
            f"path={path}",
            f"query={_truncate(query, 300) if query else '-'}",
            f"exception={type(exc).__name__}: {_truncate(str(exc), 800)}",
        ]
    )
    if is_transient_db_disconnect(exc):
        # 连接查询途中断（failover / 重新部署 dispose engine / 网络抖动）。
        # ReadRetryMiddleware 已对幂等 GET 自动重试一次；走到这里说明重试仍失败
        # （多为持续性 DB 故障）。属基础设施瞬时事件，不 P1 paging，降 P3 保留可见性。
        await send_error_alert(
            level="P3",
            title="box-forge 数据库连接瞬断（自动重试仍失败）",
            body=body,
            settings=settings,
            dedupe_key=f"db_disconnect:{request.method}:{_dedupe_path(path)}",
        )
        return
    await send_error_alert(
        level="P1",
        title="box-forge API 未捕获异常",
        body=body,
        settings=settings,
        dedupe_key=f"api_exception:{request.method}:{_dedupe_path(path)}:{type(exc).__name__}",
    )


async def alert_api_5xx_response(
    *,
    request: Request,
    status_code: int,
    settings: Settings,
) -> None:
    path = request.url.path
    await send_error_alert(
        level="P1",
        title=f"box-forge API 返回 {status_code}",
        body="\n".join(
            [
                f"method={request.method}",
                f"path={path}",
                f"query={_truncate(request.url.query, 300) if request.url.query else '-'}",
                "说明=请求已经返回 5xx；请看 API/Caddy 日志定位栈和 upstream 状态。",
            ]
        ),
        settings=settings,
        dedupe_key=f"api_5xx:{request.method}:{_dedupe_path(path)}:{status_code}",
    )


def _generation_failure_level(error_code: str) -> str:
    if error_code in {INTERNAL, UPSTREAM_UNAVAILABLE, RATE_LIMITED}:
        return "P2"
    if error_code in {"all_assets_persist_failed", "some_assets_persist_failed"}:
        return "P2"
    if error_code == "worker_interrupted":
        # worker 部署重启 / job_timeout 后重投的中断恢复——基础设施瞬时事件，
        # 与 db_disconnect 同档：不 paging，保留可见性。
        return "P3"
    if error_code in {INVALID_REQUEST, CONTENT_FILTERED, EMPTY_OUTPUT}:
        # 用户换个说法 / 重试即可，不 paging（empty_output：文本模型没写出内容）。
        return "P3"
    return "P2"


async def alert_generation_failed(
    *,
    generation_id: str,
    kind: str,
    model_id: str,
    error_code: str,
    error_message: str,
    settings: Settings,
    response_headers: dict[str, str] | None = None,
    backend_model_id: str | None = None,
    http_status: int | None = None,
    context: dict[str, Any] | None = None,
) -> None:
    """渲染并发送一条生成失败告警。

    `error_code` 是归一化后的内部码；`error_message` 可能来自本地检查、
    上游 API 或产物保存。保持原文，用中性标签避免错误归因。

    `model_id` 是 box-forge 内部 logical_id（registry 用），供应商不认；
    `backend_model_id` 是真正发给上游的 model 名（如 doubao-seedance-2-0-260128），
    与 `http_status` 一起渲染让 UCloud / 火山等可直接定位。两者皆 optional 以保
    向后兼容（老 caller 不传仍工作）。
    """
    level = _generation_failure_level(error_code)
    lines = [
        f"generation_id={generation_id}",
        f"kind={kind}",
        f"logical_model_id={model_id}",
        f"backend_model_id={backend_model_id or '-'}",
        f"http_status={http_status if http_status is not None else '-'}",
        f"错误详情={_truncate(error_message, 1200)}",
    ]
    # 上游 trace headers (X-Modelverse-* / X-Dsa-*) 是 UCloud 工单定位的关键。
    if response_headers:
        for k in sorted(response_headers):
            lines.append(f"{k}={_truncate(response_headers[k], 200)}")
    if context is not None:
        lines.extend(format_generation_alert_context(context))
    body = truncate_alert_text("\n".join(lines), 18000)
    if context is not None:
        body += format_generation_asset_links(context, byte_limit=18000 - alert_text_bytes(body))
    await send_error_alert(
        level=level,
        title=f"box-forge 生成失败: {error_code}",
        body=body,
        settings=settings,
        dedupe_key=f"generation_failed:{kind}:{model_id}:{error_code}",
    )


async def alert_frontend_error(
    *,
    payload: FrontendLogIn,
    user: User,
    settings: Settings,
) -> None:
    context_type = ""
    if payload.context:
        context_type = payload.context.get("type", "")
    await send_error_alert(
        level="P2",
        title="box-forge 前端错误上报",
        body="\n".join(
            [
                f"user_id={user.id}",
                f"user={user.name}",
                f"url={_truncate(payload.url or '-', 500)}",
                f"type={context_type or '-'}",
                f"message={_truncate(payload.message, 800)}",
                f"stack={_truncate(payload.stack or '-', 1200)}",
            ]
        ),
        settings=settings,
        dedupe_key=f"frontend_error:{context_type}:{_truncate(payload.message, 120)}",
    )


def reset_error_alert_state_for_tests() -> None:
    _last_error_alert.clear()
