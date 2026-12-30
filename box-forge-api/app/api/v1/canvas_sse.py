"""画布写入事件流（spec §4.3）：先订阅、再从 canvas_ops 补放、再接实时；支持 Last-Event-ID 续传。

运行事件（run / node_run）透传，不补放；每条连接订阅确认之后先发一帧不带 id 的 ready，
客户端收到它才整份重读运行状态（响应头早于订阅到达，以它为准会漏掉中间的运行事件）。

准入与 REST 同序同义：总开关关着 404（先于身份）→ 只收网页会话 → 试点准入或管理员角色
→ 归属人（须过试点）或只读管理员。
全程短 session，不让长连接占着数据库连接。
"""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import StreamingResponse

from app.api import sse_resume
from app.api.v1 import sse as sse_routes
from app.api.v1.canvases import canvas_view_error
from app.api.v1.sse import SSE_HEADERS, sse_responses
from app.canvas.access import CanvasReader, require_canvas_reader_for_sse
from app.canvas.runs import RUN_PASSTHROUGH
from app.canvas.service import (
    CANVAS_DELETED_EVENT,
    CANVAS_REPLAY_MAX_OPS,
    CANVAS_REPLAY_MAX_ROWS,
    CanvasNotFound,
    CanvasPilotRequired,
    CanvasService,
    canvas_channel,
)
from app.infra.db import short_session

router = APIRouter(prefix="/sse", tags=["sse"])

_RESPONSES = sse_responses(
    "Server-Sent Events stream（id = 画布写入序号，支持 Last-Event-ID 续传）"
)


@router.get(
    "/canvases/{canvas_id}/events",
    response_class=StreamingResponse,
    responses=_RESPONSES,
)
async def stream_canvas_events(
    canvas_id: uuid.UUID,
    request: Request,
    after: int = Query(0, ge=0, le=sse_resume.MAX_SEQ),
    last_event_id: str | None = Header(None, alias="Last-Event-ID"),
    reader: CanvasReader = Depends(require_canvas_reader_for_sse),
) -> StreamingResponse:
    factory = request.app.state.session_factory
    bus = request.app.state.event_bus
    settings = request.app.state.settings

    async def _check(session: Any) -> None:
        await CanvasService(session, bus, settings).view_canvas(
            canvas_id, reader.user, audit=False, viewer_pilot=reader.pilot
        )

    try:
        await short_session(factory, _check)
    except (CanvasNotFound, CanvasPilotRequired) as exc:
        # 与 REST 同一文案（响应体一致），前端两处按同一种「画布不可用」处理
        raise canvas_view_error(exc) from exc

    first_fetch = True

    async def backlog(after_seq: int) -> list[tuple[int, str, dict[str, Any]]]:
        nonlocal first_fetch
        check_live, first_fetch = first_fetch, False

        async def _load(session: Any) -> list[tuple[int, str, dict[str, Any]]]:
            service = CanvasService(session, bus, settings)
            if check_live:
                # 首次补放在订阅确认之后查库：检查通过到订阅完成之间被删的画布，删除推送早于
                # 订阅、本连接收不到，这里补上（订阅之后的删除照常由实时流带来）
                current = await service.live_seq(canvas_id)
                if current is None:
                    raise sse_resume.EndStream(CANVAS_DELETED_EVENT)
                # 续传起点超过画布现有的序号：手上的画布与库里对不上，不从一个还不存在的
                # 序号往后等（那之前的写入会被当成重复丢掉），改发 reload 让客户端整份重读
                if after_seq > current:
                    raise sse_resume.EndStream(sse_resume.RELOAD_EVENT)
            # 先只读序号与 op 数：积压太多（行数或 op 总数任一超限）不逐条补放，也不取正文，
            # 事件流改发 reload，客户端整份重新读取
            sizes = await service.ops_backlog_sizes(
                canvas_id, after_seq, limit=CANVAS_REPLAY_MAX_ROWS
            )
            if (
                len(sizes) > CANVAS_REPLAY_MAX_ROWS
                or sum(count for _, count in sizes) > CANVAS_REPLAY_MAX_OPS
            ):
                raise sse_resume.BacklogTooLong
            if not sizes:
                return []
            # 正文只取到计数时看到的最后一条：之后才落库的写入由实时流 / 补缺口带来
            rows = await service.ops_after(canvas_id, after_seq, through_seq=sizes[-1][0])
            return [
                (
                    r.seq,
                    "ops",
                    {"origin": r.origin, "client_op_id": r.client_op_id, "ops": list(r.ops)},
                )
                for r in rows
            ]

        result: list[tuple[int, str, dict[str, Any]]] = await short_session(factory, _load)
        return result

    return StreamingResponse(
        sse_resume.replay_then_stream(
            event_bus=bus,
            channel=canvas_channel(canvas_id),
            after_seq=sse_resume.resume_seq(last_event_id, after),
            fetch_backlog=backlog,
            # 调用时再读：所有 SSE 流共用一个心跳常量（测试改一处全生效）
            heartbeat_seconds=sse_routes.SSE_HEARTBEAT_SECONDS,
            control_types=frozenset({CANVAS_DELETED_EVENT}),
            passthrough_types=RUN_PASSTHROUGH,
            ready_type=sse_resume.READY_EVENT,
        ),
        media_type="text/event-stream",
        headers=SSE_HEADERS,
    )
