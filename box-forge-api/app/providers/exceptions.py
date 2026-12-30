"""Provider 错误归一化。所有上游 API 错误必须映射到下面 7 个 error_code 之一。"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import httpx

WrappedRemapFn = Callable[[str], bool]

INVALID_REQUEST = "invalid_request"
CONTENT_FILTERED = "content_filtered"
RATE_LIMITED = "rate_limited"
QUOTA_EXCEEDED = "quota_exceeded"
UPSTREAM_UNAVAILABLE = "upstream_unavailable"
UNAUTHORIZED = "unauthorized"
INTERNAL = "internal"
# 文本生成：模型返回空正文（text spec §3.2）。不在重试集合里，交给用户重新生成。
EMPTY_OUTPUT = "empty_output"
UPSTREAM_NETWORK_EXCEPTIONS = (
    httpx.TimeoutException,
    httpx.NetworkError,
    httpx.RemoteProtocolError,
)


class ProviderError(Exception):
    """Provider 调用上游失败时抛出。

    所有字段都进 generations.error_code/error_message/provider_response。
    """

    def __init__(
        self,
        error_code: str,
        message: str,
        raw: dict[str, Any] | None = None,
        response_headers: dict[str, str] | None = None,
        *,
        http_status: int | None = None,
    ) -> None:
        super().__init__(f"{error_code}: {message}")
        self.error_code = error_code
        self.message = message
        self.raw = raw
        self.response_headers = response_headers
        # 上游 HTTP 状态码（如 502/504）；网络层失败 None。供 alert / UCloud 工单定位用。
        self.http_status = http_status


def network_error_message(exc: Exception, *, context: str = "network error") -> str:
    detail = str(exc).strip()
    if detail:
        return f"{context}: {type(exc).__name__}: {detail}"
    return f"{context}: {type(exc).__name__}"


def upstream_network_error(
    exc: Exception,
    *,
    context: str = "network error",
) -> ProviderError:
    return ProviderError(UPSTREAM_UNAVAILABLE, network_error_message(exc, context=context))


def is_retryable_provider_error(exc: ProviderError) -> bool:
    return exc.error_code == UPSTREAM_UNAVAILABLE


def _is_closed_endpoint(message: str, code: str) -> bool:
    """网关可能将接入点关闭的 400 错误嵌入 5xx 响应，优先识别上游错误码。"""
    return "invalidendpoint.closedendpoint" in f"{code} {message}".lower()


def is_sensitive_content(text: str) -> bool:
    """上游内容审核错误可能出现在嵌套消息中，归为不可重试的素材或提示词问题。"""
    return "sensitivecontentdetected" in text.lower()


def raise_for_ucloud_status(
    resp: httpx.Response,
    *,
    response_headers: dict[str, str] | None = None,
    detect_content_filter: bool = False,
    remap_wrapped_5xx: WrappedRemapFn | None = None,
) -> None:
    """UCloud OpenAI-兼容 / Gemini-style 网关错误响应统一映射。

    本函数被 ucloud_image / ucloud_video / ucloud_gemini_image 三个 provider 共用——
    它们的 _raise_for_status 之前是三份高度相似的拷贝，差别仅在两处 flag。

    - detect_content_filter: 400 + message 含 "policy" / code 含 "filter" 时
      映射到 CONTENT_FILTERED；False 时统一 INVALID_REQUEST。Gemini 路径无此识别。
    - remap_wrapped_5xx: 可选回调，传入 message 返回 True 时把 5xx 重映射成
      INVALID_REQUEST。video 路径用 _looks_like_wrapped_invalid_request 识别
      上游把 400 错误包成 5xx 的情况。

    错误码归一规则与拷贝版本完全一致；改动 = 行为变更，必须先 spec。
    例外（画布第 2 批终审收尾）：上游 InvalidEndpoint.ClosedEndpoint（模型接入点关闭 / 暂不可用）
    无论直接 400 还是包在 5xx 里，都归 UPSTREAM_UNAVAILABLE，不当成用户的参数问题；
    detect_content_filter=True 时 *SensitiveContentDetected（内容审核拦截）同样不分 400 / 5xx
    归 CONTENT_FILTERED。
    """
    try:
        payload: Any = resp.json()
    except ValueError:
        payload = {"error": {"message": resp.text}}
    err = payload.get("error", {}) if isinstance(payload, dict) else {}
    message = ""
    code = ""
    if isinstance(err, dict):
        message = str(err.get("message", ""))
        code = str(err.get("code", ""))

    hdrs = response_headers
    status = resp.status_code
    if status == 401:
        raise ProviderError(
            UNAUTHORIZED,
            message or "unauthorized",
            raw=payload,
            response_headers=hdrs,
            http_status=status,
        )
    if status == 403:
        # UCloud 网关用 403 + "api key quota exceeded" 返回日/月配额超额
        if "quota" in message.lower():
            raise ProviderError(
                QUOTA_EXCEEDED,
                message or "quota exceeded",
                raw=payload,
                response_headers=hdrs,
                http_status=status,
            )
        raise ProviderError(
            UNAUTHORIZED,
            message or "forbidden",
            raw=payload,
            response_headers=hdrs,
            http_status=status,
        )
    if status == 429:
        if "quota" in message.lower():
            raise ProviderError(
                QUOTA_EXCEEDED,
                message or "quota exceeded",
                raw=payload,
                response_headers=hdrs,
                http_status=status,
            )
        raise ProviderError(
            RATE_LIMITED,
            message or "rate limited",
            raw=payload,
            response_headers=hdrs,
            http_status=status,
        )
    if (
        detect_content_filter
        and (status == 400 or 500 <= status < 600)
        and is_sensitive_content(f"{code} {message}")
    ):
        raise ProviderError(
            CONTENT_FILTERED,
            message or "content filtered",
            raw=payload,
            response_headers=hdrs,
            http_status=status,
        )
    if (status == 400 or 500 <= status < 600) and _is_closed_endpoint(message, code):
        raise ProviderError(
            UPSTREAM_UNAVAILABLE,
            message or "model endpoint closed",
            raw=payload,
            response_headers=hdrs,
            http_status=status,
        )
    if status == 400:
        if detect_content_filter and ("policy" in message.lower() or "filter" in code.lower()):
            raise ProviderError(
                CONTENT_FILTERED,
                message or "content filtered",
                raw=payload,
                response_headers=hdrs,
                http_status=status,
            )
        raise ProviderError(
            INVALID_REQUEST,
            message or "invalid request",
            raw=payload,
            response_headers=hdrs,
            http_status=status,
        )
    if 500 <= status < 600:
        if remap_wrapped_5xx is not None and remap_wrapped_5xx(message):
            raise ProviderError(
                INVALID_REQUEST,
                message or "invalid request",
                raw=payload,
                response_headers=hdrs,
                http_status=status,
            )
        raise ProviderError(
            UPSTREAM_UNAVAILABLE,
            message or "upstream unavailable",
            raw=payload,
            response_headers=hdrs,
            http_status=status,
        )
    raise ProviderError(
        INTERNAL,
        message or f"unexpected status {status}",
        raw=payload,
        response_headers=hdrs,
        http_status=status,
    )
