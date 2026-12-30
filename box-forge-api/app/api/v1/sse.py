"""SSE 路由：/sse/generations/{id} 推送 generation 事件流。"""

from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import aclosing, suppress
from typing import Any, cast

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse

from app.deps import get_settings_dep, resolve_current_user_for_sse
from app.models import User
from app.observability.events import DISCOVER_EVENTS_CHANNEL, Event
from app.providers.registry import ProviderRegistry
from app.services.generation_service import GenerationService
from app.settings import Settings

# 带心跳的 SSE 流（通知 / 发现页 / 画布）共用的空闲心跳间隔：低于代理（nginx / Caddy）的空闲断流时限
SSE_HEARTBEAT_SECONDS = 25.0

router = APIRouter(prefix="/sse", tags=["sse"])


def _get_registry(request: Request) -> ProviderRegistry:
    return cast(ProviderRegistry, request.app.state.provider_registry)


TERMINAL_STATUSES = {"succeeded", "partial", "failed", "cancelled"}


SSE_HEADERS: dict[str, str] = {
    "Cache-Control": "no-cache",
    "X-Accel-Buffering": "no",  # nginx 前置时禁缓冲
}
SSE_HEARTBEAT = b": ping\n\n"


def sse_responses(
    description: str = "Server-Sent Events stream",
) -> dict[int | str, dict[str, Any]]:
    """OpenAPI 里流式端点的 200 描述（各 SSE 路由共用）。"""
    return {
        200: {
            "content": {"text/event-stream": {"schema": {"type": "string"}}},
            "description": description,
        }
    }


_SSE_RESPONSES = sse_responses()


async def next_event_or_heartbeat(
    events: AsyncIterator[Event], heartbeat_seconds: float
) -> AsyncGenerator[Event | None, None]:
    """逐个产出实时事件；空闲满 heartbeat_seconds 产出一次 None（调用方据此发心跳）。

    源结束即结束。被关闭（客户端断开）时取消挂起的读取，订阅方可以安全释放。
    调用方须用 `aclosing(...)` 包住，保证关闭时机确定。
    """
    iterator = events.__aiter__()
    pending: asyncio.Future[Event] | None = None
    try:
        while True:
            if pending is None:
                pending = asyncio.ensure_future(anext(iterator))
            try:
                event = await asyncio.wait_for(asyncio.shield(pending), timeout=heartbeat_seconds)
            except TimeoutError:
                yield None
                continue
            except StopAsyncIteration:
                return
            pending = None
            yield event
    finally:
        if pending is not None and not pending.done():
            pending.cancel()
            with suppress(asyncio.CancelledError):
                await pending


async def _get_generation_with_short_session(
    *,
    session_factory: Any,
    settings: Settings,
    registry: ProviderRegistry,
    owner_id: uuid.UUID,
    generation_id: uuid.UUID,
) -> Any:
    """Fetch one generation and always close the session, even on stream cancel."""
    session = session_factory()
    try:
        service = GenerationService(session=session, settings=settings, registry=registry)
        return await service.get_generation(owner_id=owner_id, generation_id=generation_id)
    finally:
        await asyncio.shield(session.close())


async def _broadcast_event_stream(
    event_bus: Any,  # EventBus protocol from app.observability.events
    channel: str,
    heartbeat_seconds: float,
) -> AsyncIterator[bytes]:
    """Subscribe to `channel`, yield SSE-formatted frames; emit `: ping\\n\\n`
    every `heartbeat_seconds` of idle to keep proxies from closing the connection.

    Used by both /sse/user/notifications (per-user channel) and
    /sse/discover/events (global channel) — the two only differ in channel name;
    both pass SSE_HEARTBEAT_SECONDS.
    """
    async with (
        aclosing(event_bus.subscribe(channel)) as events,
        aclosing(next_event_or_heartbeat(events, heartbeat_seconds)) as ticks,
    ):
        async for event in ticks:
            if event is None:
                yield SSE_HEARTBEAT
                continue
            payload = {"type": event.type, "payload": event.payload}
            yield f"event: {event.type}\ndata: {json.dumps(payload)}\n\n".encode()


@router.get(
    "/generations/{generation_id}",
    response_class=StreamingResponse,
    responses=_SSE_RESPONSES,
)
async def stream_generation_events(
    generation_id: uuid.UUID,
    request: Request,
    user: User = Depends(resolve_current_user_for_sse),
    settings: Settings = Depends(get_settings_dep),
) -> StreamingResponse:
    registry = _get_registry(request)
    session_factory = request.app.state.session_factory

    # 初查用 short-lived session,出 async with 立刻归还连接 ——
    # 不能用 Depends(get_db_session),否则连接会挂在 StreamingResponse
    # 生命周期内,client 断开时 cancel chain 让 asyncpg 来不及 graceful close
    gen = await _get_generation_with_short_session(
        session_factory=session_factory,
        settings=settings,
        registry=registry,
        owner_id=user.id,
        generation_id=generation_id,
    )
    if gen is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)

    event_bus = request.app.state.event_bus
    channel = f"gen:{generation_id}:events"
    user_id = user.id

    async def event_stream() -> AsyncIterator[bytes]:
        # 1) 先 attach（订阅命令同步完成）
        async with event_bus.attach(channel) as events:
            # 2) 用一个新鲜 session 再查一次状态——防 Pub/Sub 晚订阅 race
            #    （worker 已 publish done，前端订阅又晚了，否则会卡 loading）
            latest = await _get_generation_with_short_session(
                session_factory=session_factory,
                settings=settings,
                registry=registry,
                owner_id=user_id,
                generation_id=generation_id,
            )
            if latest is not None and latest.status in TERMINAL_STATUSES:
                payload = {"type": "done", "payload": {"state": latest.status}}
                yield f"event: done\ndata: {json.dumps(payload)}\n\n".encode()
                return

            # 3) 还在跑：正常推 events
            async for event in events:
                payload = {"type": event.type, "payload": event.payload}
                yield f"event: {event.type}\ndata: {json.dumps(payload)}\n\n".encode()
                if event.type == "done":
                    break

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers=SSE_HEADERS,
    )


@router.get(
    "/user/notifications",
    response_class=StreamingResponse,
    responses=_SSE_RESPONSES,
)
async def stream_user_notifications(
    request: Request,
    user: User = Depends(resolve_current_user_for_sse),
) -> StreamingResponse:
    """user-scoped 通知流。channel 由 user.id 推导，不接受参数（防越权）。

    长连接：客户端断开为唯一退出条件。
    """
    return StreamingResponse(
        _broadcast_event_stream(
            event_bus=request.app.state.event_bus,
            channel=f"user:{user.id}:notifications",
            heartbeat_seconds=SSE_HEARTBEAT_SECONDS,
        ),
        media_type="text/event-stream",
        headers=SSE_HEADERS,
    )


@router.get(
    "/discover/events",
    response_class=StreamingResponse,
    responses=_SSE_RESPONSES,
)
async def stream_discover_events(
    request: Request,
    user: User = Depends(resolve_current_user_for_sse),
) -> StreamingResponse:
    """全员 Discover stats 变更广播。

    channel 不绑 user_id，所有登录客户端订阅同一频道 DISCOVER_EVENTS_CHANNEL。
    长连接：客户端断开为唯一退出条件；SSE_HEARTBEAT_SECONDS
    超时即发 SSE comment 心跳防 nginx/Caddy idle 断流。
    """
    del user  # 鉴权用，值不需要（channel 不分用户）
    return StreamingResponse(
        _broadcast_event_stream(
            event_bus=request.app.state.event_bus,
            channel=DISCOVER_EVENTS_CHANNEL,
            heartbeat_seconds=SSE_HEARTBEAT_SECONDS,
        ),
        media_type="text/event-stream",
        headers=SSE_HEADERS,
    )
