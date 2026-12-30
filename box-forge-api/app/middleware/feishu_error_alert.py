"""5xx / 未捕获异常时向飞书发告警的纯 ASGI middleware。

为什么不用 @app.middleware("http") / BaseHTTPMiddleware:
  BaseHTTPMiddleware 在 client 断开(SSE / 慢请求 / 浏览器 cancel)时会通过
  anyio TaskGroup cancel 内部的 call_next coroutine,把 CancelledError 传到
  正在使用 DB session 的 endpoint —— asyncpg connection 此时无法干净归还
  pool,只能等 GC,触发大量
    "Exception terminating connection ... CancelledError"
    "The garbage collector is trying to clean up non-checked-in connection"
  Starlette 文档已明确警告 BaseHTTPMiddleware 与 streaming / DB 的兼容问题。
  纯 ASGI middleware 直接 wrap send,不引入额外 cancellation 边界,DB session
  生命周期完全由 endpoint dependency (get_session) 控制。
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from fastapi import Request

from app.observability.error_alerts import alert_api_5xx_response, alert_api_exception
from app.settings import get_settings

if TYPE_CHECKING:
    from starlette.types import ASGIApp, Message, Receive, Scope, Send


class FeishuErrorAlertMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        settings = get_settings()
        # 默认 500 —— 异常路径下没有 http.response.start,告警仍按 5xx 语义走
        response_status = 500

        async def send_wrapper(message: Message) -> None:
            nonlocal response_status
            if message["type"] == "http.response.start":
                response_status = message["status"]
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        except Exception as exc:
            request = Request(scope, receive=receive)
            await alert_api_exception(request=request, exc=exc, settings=settings)
            raise

        if response_status >= 500:
            request = Request(scope, receive=receive)
            await alert_api_5xx_response(
                request=request,
                status_code=response_status,
                settings=settings,
            )
