"""EventBus 抽象 + InMemory 实现 + Redis 实现。

设计：
- EventBus 是 Protocol，方便单测注入 InMemoryEventBus
- InMemoryEventBus 用 asyncio.Queue 字典——单进程 fan-out
- RedisEventBus 用 pub/sub channel 名做隔离——跨进程 fan-out（worker publish, api subscribe）
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
from collections import defaultdict
from collections.abc import AsyncIterator
from dataclasses import asdict, dataclass
from typing import Any, Protocol

import redis.asyncio as redis

log = logging.getLogger(__name__)

DISCOVER_EVENTS_CHANNEL = "discover:events"
"""全员发现页 stats 广播 channel。

订阅者:所有打开 Discover 页的 client(通过 /api/v1/sse/discover/events)。
发布者:
- worker `_publish_user_notification` 在 generation succeeded 时 fan-out N 条 asset_added
- API `_publish_deleted_event` 在单/批删 asset 时 fan-out 一条 asset_removed
"""


@dataclass
class Event:
    type: str
    payload: dict[str, Any]


class EventBus(Protocol):
    async def publish(self, channel: str, event: Event) -> None: ...

    def subscribe(self, channel: str) -> AsyncIterator[Event]: ...

    def attach(self, channel: str) -> contextlib.AbstractAsyncContextManager[AsyncIterator[Event]]:
        """订阅一个 channel：__aenter__ 返回时订阅命令已完成（防止晚订阅 race）。

        与 subscribe() 不同——subscribe 是 async generator，第一次 __anext__ 才真正订阅。
        attach() 是 ctx manager，进入 ctx 那一刻订阅就已生效，外部可以安全地查 DB 当前状态
        然后判断是否已 terminal。
        """
        ...


class InMemoryEventBus:
    """进程内 EventBus；测试与单进程 fallback 用。"""

    def __init__(self) -> None:
        self._queues: dict[str, list[asyncio.Queue[Event]]] = defaultdict(list)

    async def publish(self, channel: str, event: Event) -> None:
        for q in list(self._queues.get(channel, [])):
            await q.put(event)

    async def subscribe(self, channel: str) -> AsyncIterator[Event]:
        q: asyncio.Queue[Event] = asyncio.Queue()
        self._queues[channel].append(q)
        try:
            while True:
                yield await q.get()
        finally:
            self._queues[channel].remove(q)

    @contextlib.asynccontextmanager
    async def attach(self, channel: str) -> AsyncIterator[AsyncIterator[Event]]:
        q: asyncio.Queue[Event] = asyncio.Queue()
        self._queues[channel].append(q)

        async def _iter() -> AsyncIterator[Event]:
            while True:
                yield await q.get()

        try:
            yield _iter()
        finally:
            if q in self._queues[channel]:
                self._queues[channel].remove(q)


class RedisEventBus:
    """Redis pub/sub 实现。worker publish，api subscribe 跨进程。"""

    def __init__(self, client: redis.Redis) -> None:
        self._client = client

    async def publish(self, channel: str, event: Event) -> None:
        payload = json.dumps(asdict(event))
        await self._client.publish(channel, payload)

    async def subscribe(self, channel: str) -> AsyncIterator[Event]:
        pubsub = self._client.pubsub()
        await pubsub.subscribe(channel)
        try:
            async for message in pubsub.listen():
                if message.get("type") != "message":
                    continue
                data = json.loads(message["data"])
                yield Event(type=data["type"], payload=data.get("payload", {}))
        finally:
            await _close_pubsub(pubsub, channel)

    @contextlib.asynccontextmanager
    async def attach(self, channel: str) -> AsyncIterator[AsyncIterator[Event]]:
        """redis-py 的 subscribe 只把命令写出去就返回：读到服务端的订阅确认才算生效。

        确认之前到的消息（按 Redis 的回复顺序不该有）也不丢，先交出去；等不到确认就
        释放连接并抛 TimeoutError，不假装已经在听。
        """
        pubsub = self._client.pubsub()
        try:
            await pubsub.subscribe(channel)
            early = await _await_subscribed(pubsub, channel)
        except BaseException:
            await _close_pubsub(pubsub, channel)
            raise

        async def _iter() -> AsyncIterator[Event]:
            for message in early:
                yield _to_event(message)
            async for message in pubsub.listen():
                if message.get("type") != "message":
                    continue
                yield _to_event(message)

        try:
            yield _iter()
        finally:
            await _close_pubsub(pubsub, channel)


ATTACH_CONFIRM_TIMEOUT_SECONDS = 5.0


def _to_event(message: dict[str, Any]) -> Event:
    data = json.loads(message["data"])
    return Event(type=data["type"], payload=data.get("payload", {}))


def _as_text(value: Any) -> Any:
    return value.decode() if isinstance(value, bytes) else value


async def _await_subscribed(pubsub: Any, channel: str) -> list[dict[str, Any]]:
    """读到这个频道的 subscribe 确认为止；返回确认之前就到的消息。"""
    loop = asyncio.get_running_loop()
    deadline = loop.time() + ATTACH_CONFIRM_TIMEOUT_SECONDS
    early: list[dict[str, Any]] = []
    while True:
        remaining = deadline - loop.time()
        if remaining <= 0:
            raise TimeoutError(
                f"redis did not confirm SUBSCRIBE {channel!r} "
                f"within {ATTACH_CONFIRM_TIMEOUT_SECONDS}s"
            )
        message = await pubsub.get_message(ignore_subscribe_messages=False, timeout=remaining)
        if message is None:
            continue
        kind = _as_text(message.get("type"))
        if kind == "subscribe" and _as_text(message.get("channel")) == channel:
            return early
        if kind == "message":
            early.append(message)


async def _close_pubsub(pubsub: Any, channel: str) -> None:
    """退订失败（连接已坏等）只记日志：连接照样关掉（关连接服务端就不再推送），
    也不盖住调用方正在抛的异常。"""
    try:
        await pubsub.unsubscribe(channel)
    except Exception:
        log.warning("event_bus_unsubscribe_failed channel=%s", channel, exc_info=True)
    finally:
        # redis-py 5 弃用 close()；aclose() 在 stubs 里未标注。
        await pubsub.aclose()
