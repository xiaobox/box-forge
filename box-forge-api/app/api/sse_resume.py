"""带序号、可续传的 SSE 流（画布写入事件，spec §4.3）。

事件先落库再广播，所以任何断线都能按序号补放：先 attach 订阅（订阅确认之后才查库，防晚订阅丢消息），
再补放 after_seq 之后的历史，然后接实时流；实时流里 seq ≤ 已发的丢弃，跳号时先回库补齐缺口。
自 growth 分支 app/api/v1/growth_sse.py 抽出（与增长流程无关的部分）。

控制事件（调用方用 control_types 声明的、不带 seq 的事件，如画布已删除）输出一帧不带 id 的
控制帧后结束流：不改动客户端的 Last-Event-ID，也不补放。其他不带 seq 的事件丢弃。
补放回调抛 EndStream(control_type) 时同理：输出一帧不带 id 的该类型控制帧后结束。
BacklogTooLong 是其中一种（积压超过调用方的上限 → reload，客户端整份重新读取后再按新序号订阅）。

透传事件（调用方用 passthrough_types 声明的、不带 seq 的事件，如画布的运行事件）
输出一帧不带 id 的帧后继续，不补放。

就绪帧（调用方给了 ready_type，如画布的 ready）：订阅确认之后、补放之前先输出一帧不带 id、
负载为空的该类型帧。透传事件不补放，客户端收到它才整份重读那部分状态——响应头早于订阅到达，
以响应头为准会漏掉中间发出的透传事件。不改动客户端的 Last-Event-ID，也不结束流。
"""

from __future__ import annotations

import json
import logging
import re
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import aclosing
from typing import Any

log = logging.getLogger(__name__)

MAX_SEQ = 2**31 - 1  # 序号列是 PostgreSQL INTEGER
_SEQ_TEXT = re.compile(r"[0-9]{1,10}")

Backlog = Callable[[int], Awaitable[list[tuple[int, str, dict[str, Any]]]]]
RELOAD_EVENT = "reload"
READY_EVENT = "ready"


class EndStream(Exception):  # noqa: N818
    """补放回调抛出：不再补放，流输出一帧不带 id 的 control_type 控制帧后结束。"""

    def __init__(self, control_type: str) -> None:
        super().__init__(control_type)
        self.control_type = control_type


class BacklogTooLong(EndStream):
    """积压超过上限：不再逐条补放，改发 reload 让客户端整份重新读取。"""

    def __init__(self) -> None:
        super().__init__(RELOAD_EVENT)


def _frame(seq: int, type_: str, payload: dict[str, Any]) -> bytes:
    body = {"type": type_, "payload": {**payload, "seq": seq}}
    return f"id: {seq}\nevent: {type_}\ndata: {json.dumps(body)}\n\n".encode()


def _control_frame(type_: str, payload: dict[str, Any]) -> bytes:
    body = {"type": type_, "payload": payload}
    return f"event: {type_}\ndata: {json.dumps(body)}\n\n".encode()


async def _backlog_or_control(
    fetch_backlog: Backlog, after_seq: int, channel: str
) -> list[tuple[int, str, dict[str, Any]]] | bytes:
    """补放积压；回调抛 EndStream 时返回对应的控制帧，调用方输出后结束流。"""
    try:
        return await fetch_backlog(after_seq)
    except EndStream as end:
        log.info(
            "sse_resume ending stream channel=%s after=%s control=%s",
            channel,
            after_seq,
            end.control_type,
        )
        return _control_frame(end.control_type, {})


def _live_seq(payload: dict[str, Any]) -> int | None:
    seq = payload.get("seq")
    if isinstance(seq, bool) or not isinstance(seq, int):
        return None
    return seq


async def replay_then_stream(
    *,
    event_bus: Any,
    channel: str,
    after_seq: int,
    fetch_backlog: Backlog,
    heartbeat_seconds: float,
    control_types: frozenset[str] = frozenset(),
    passthrough_types: frozenset[str] = frozenset(),
    ready_type: str | None = None,
) -> AsyncGenerator[bytes, None]:
    # 函数内导入：画布事件流在 app.api.v1 包里引用本模块，顶层导入 app.api.v1.sse
    # 会先执行 v1 包的 __init__，回头拿到只初始化了一半的本模块（循环导入）
    from app.api.v1.sse import SSE_HEARTBEAT, next_event_or_heartbeat

    async with event_bus.attach(channel) as events:
        if ready_type is not None:
            # 订阅已确认：此后发出的透传事件都会送到，客户端以这一帧为准重读不补放的状态
            yield _control_frame(ready_type, {})
        last = after_seq
        backlog = await _backlog_or_control(fetch_backlog, last, channel)
        if isinstance(backlog, bytes):
            yield backlog
            return
        for seq, type_, payload in backlog:
            yield _frame(seq, type_, payload)
            last = seq
        async with aclosing(next_event_or_heartbeat(events, heartbeat_seconds)) as ticks:
            async for event in ticks:
                if event is None:
                    yield SSE_HEARTBEAT
                    continue
                live_seq = _live_seq(event.payload)
                if live_seq is None:
                    if event.type in control_types:
                        yield _control_frame(event.type, event.payload)
                        return
                    if event.type in passthrough_types:
                        # 运行事件：不补放、不改动续传点，原样透传后继续
                        # （重连后客户端整份重读运行状态）
                        yield _control_frame(event.type, event.payload)
                        continue
                    log.debug(
                        "sse_resume live event without seq channel=%s type=%s", channel, event.type
                    )
                    continue
                if live_seq <= last:
                    continue
                if live_seq > last + 1:
                    gap = await _backlog_or_control(fetch_backlog, last, channel)
                    if isinstance(gap, bytes):
                        yield gap
                        return
                    for seq, type_, payload in gap:
                        yield _frame(seq, type_, payload)
                        last = seq
                    if live_seq <= last:
                        continue
                live = {k: v for k, v in event.payload.items() if k != "seq"}
                yield _frame(live_seq, event.type, live)
                last = live_seq


def resume_seq(last_event_id: str | None, after: int) -> int:
    """续传起点：Last-Event-ID 优先（只认 ASCII 数字且不超过序号上限），不可用时退回 ?after=。"""
    if last_event_id is not None:
        text = last_event_id.strip()
        if _SEQ_TEXT.fullmatch(text) and int(text) <= MAX_SEQ:
            return int(text)
    return after
