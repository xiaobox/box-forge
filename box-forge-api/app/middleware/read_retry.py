"""幂等 GET 遇「数据库连接瞬断」自动重放一次的纯 ASGI middleware。

为什么在 ASGI 层而非 endpoint：
  连接在查询途中断时，注入的 session 已不可用，重试必须用全新 session。
  在这一层重放整个 GET handler（含鉴权）最省侵入 —— 零 endpoint 改动，
  且重放时新一次 checkout 会从池里拿到健康连接（旧连接已被 SQLAlchemy invalidate）。

为什么不用 BaseHTTPMiddleware：见 app/middleware/feishu_error_alert.py 顶部注释，
  纯 ASGI 不引入额外 cancellation 边界。

安全边界（缺一不可）：
  - 仅 GET（幂等）；POST/DELETE 等不重放（batch_delete 等不能重复执行）
  - 仅在响应尚未开始下发（http.response.start 未发出）时重放，否则重复
    http.response.start 会破坏 ASGI 协议
  - 仅 is_transient_db_disconnect 为真时重放；其它异常原样抛
  - 至多重试一次：重放再失败直接抛给上层告警
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from app.infra.db import is_transient_db_disconnect
from app.observability.logging import get_logger

if TYPE_CHECKING:
    from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = get_logger(__name__)


class _ReplayableReceive:
    """让重放时 handler 能再次读到首个 http.request。

    首次**完全透传**原始 receive（含 http.disconnect —— StreamingResponse 的
    listen_for_disconnect 靠它取消长连接 SSE，绝不能吞）；仅在 arm_replay() 后的
    下一次调用回放缓存的首个 http.request，之后继续透传。

    仅服务幂等 GET（无 body / 单帧空 body），缓存单帧即足够。
    """

    def __init__(self, receive: Receive) -> None:
        self._receive = receive
        self._first_request: Message | None = None
        self._replay_pending = False

    def arm_replay(self) -> None:
        # 重放前调用：若首次读到过 http.request，下一次 __call__ 先回放它
        self._replay_pending = self._first_request is not None

    async def __call__(self) -> Message:
        if self._replay_pending:
            self._replay_pending = False
            assert self._first_request is not None
            return self._first_request
        message = await self._receive()
        if (
            self._first_request is None
            and message["type"] == "http.request"
            and not message.get("more_body", False)
        ):
            self._first_request = {
                "type": "http.request",
                "body": message.get("body", b""),
                "more_body": False,
            }
        return message


class ReadRetryMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("method") != "GET":
            await self.app(scope, receive, send)
            return

        replay_receive = _ReplayableReceive(receive)
        started = False

        async def guarded_send(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, replay_receive, guarded_send)
            return
        except Exception as exc:
            if started or not is_transient_db_disconnect(exc):
                raise
            logger.warning(
                "db_disconnect_read_retry",
                path=scope.get("path"),
                error_type=type(exc).__name__,
            )

        # 重放一次：换一条健康连接重放幂等查询。再失败直接抛给上层告警。
        replay_receive.arm_replay()
        await self.app(scope, replay_receive, send)
