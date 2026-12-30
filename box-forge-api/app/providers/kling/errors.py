"""可灵 Kling 业务错误码 → 项目 7 错误码统一映射。

可灵返回体形如 {code, message, request_id, data}；HTTP 状态码与 body.code 一般一致，
但即便 HTTP 200 若 code != 0 也是错误。错误码表见 spec §3.5 / 官方「通用信息」页。
"""

from __future__ import annotations

from typing import Any

import httpx

from app.providers.exceptions import (
    CONTENT_FILTERED,
    INTERNAL,
    INVALID_REQUEST,
    QUOTA_EXCEEDED,
    RATE_LIMITED,
    UNAUTHORIZED,
    UPSTREAM_UNAVAILABLE,
    ProviderError,
)

# 业务码 → 项目错误码。未列出的码走 HTTP 状态兜底（_status_fallback）。
_CODE_MAP: dict[int, str] = {
    1000: UNAUTHORIZED,
    1001: UNAUTHORIZED,
    1002: UNAUTHORIZED,
    1003: UNAUTHORIZED,
    1004: UNAUTHORIZED,
    1100: INTERNAL,
    1101: QUOTA_EXCEEDED,  # 账户欠费（后付费）
    1102: QUOTA_EXCEEDED,  # 资源包用完/过期（预付费）
    1103: UNAUTHORIZED,  # 请求资源无权限
    1200: INVALID_REQUEST,
    1201: INVALID_REQUEST,
    1202: INVALID_REQUEST,
    1203: INVALID_REQUEST,
    1300: CONTENT_FILTERED,  # 触发平台策略
    1301: CONTENT_FILTERED,  # 内容安全策略
    1302: RATE_LIMITED,
    1303: RATE_LIMITED,
    1304: UNAUTHORIZED,  # IP 白名单策略（重试无用，非 retryable）
    5000: UPSTREAM_UNAVAILABLE,
    5001: UPSTREAM_UNAVAILABLE,
    5002: UPSTREAM_UNAVAILABLE,
}

_TASK_CONTENT_FILTER_MARKERS = (
    "policy",
    "risk control",
    "safety",
    "sensitive",
    "策略",
    "安全",
    "风控",
    "敏感",
)


def kling_task_failure_error_code(message: str) -> str:
    msg = message.lower()
    if any(marker in msg for marker in _TASK_CONTENT_FILTER_MARKERS):
        return CONTENT_FILTERED
    return INTERNAL


def _status_fallback(status: int) -> str:
    if status == 401 or status == 403:
        return UNAUTHORIZED
    if status == 429:
        return RATE_LIMITED
    if status == 400 or status == 404:
        return INVALID_REQUEST
    if 500 <= status < 600:
        return UPSTREAM_UNAVAILABLE
    return INTERNAL


def raise_for_kling_status(resp: httpx.Response) -> None:
    """成功（HTTP 200 + code 0/缺失）静默返回；否则抛 ProviderError。"""
    try:
        payload: Any = resp.json()
    except ValueError:
        payload = {}
    code = payload.get("code") if isinstance(payload, dict) else None
    message = ""
    if isinstance(payload, dict):
        message = str(payload.get("message", ""))

    if resp.status_code == 200 and (code == 0 or code == "0" or code is None):
        return

    error_code = _CODE_MAP.get(code) if isinstance(code, int) else None
    if error_code is None:
        error_code = _status_fallback(resp.status_code)

    raise ProviderError(
        error_code,
        message or f"kling error (http={resp.status_code}, code={code})",
        raw=payload if isinstance(payload, dict) else {"raw": resp.text},
        http_status=resp.status_code,
    )
