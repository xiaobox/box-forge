"""通知 / 事件发布 helpers — 叶节点,被 persist + generation 调用,自己不依赖其他 jobs 模块。"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any, Literal

from sqlalchemy import update

from app.models import Generation
from app.observability.events import DISCOVER_EVENTS_CHANNEL, Event
from app.providers.exceptions import ProviderError
from app.schemas.notification import GenerationCompletedNotification
from app.services.discover_service import STATS_CACHE_KEY
from app.services.provider_response_cleanup import (
    retain_instruction_diagnostic,
    sanitize_provider_response,
)

# 用 façade `_jobs._log` 而非顶层 alias —— 详见 __init__.py / backfill.py 同段注释。
from app.workers import jobs as _jobs

log = logging.getLogger(__name__)
_ERROR_LOG_MESSAGE_MAX = 512
# 终态集合(generation 不可逆状态)。generation / persist 都从这里 import,
# api/v1/sse.py 另有一份同名常量(API 侧),保持各自独立。
TERMINAL_STATUSES = {"succeeded", "partial", "failed", "cancelled"}


def _truncate_error_message(message: str) -> str:
    return message[:_ERROR_LOG_MESSAGE_MAX]


async def claim_terminal_transition(
    session: Any,
    gen: Generation,
    *,
    gen_id: uuid.UUID,
    values: dict[str, Any],
    skip_log_event: str,
    skip_log_fields: dict[str, Any],
) -> bool:
    """终态守卫：只允许 arq 重投双链里先到的那条把 generation 写成终态。

    guarded UPDATE（`status NOT IN TERMINAL_STATUSES`）命中 → 同步 in-memory 对象供下游
    通知 helper 读、commit、返回 True；未命中 → rollback + 一条 warning（事件名与字段由
    调用方给，保持 persist / notify 两处日志形状不变）、返回 False，调用方必须放弃
    done / 通知 / 告警等全部副作用。

    `gen_id` 由调用方在任何 rollback 之前抓好传入：rollback 会无条件 expire session 内
    全部实例，之后再读 `gen.id` 会触发同步 lazy-load（async 下 MissingGreenlet）。
    守卫执行前也不能改 gen 的 ORM 属性：session.execute 的 autoflush 会把无守卫的
    脏属性先写进 DB，绕过守卫。
    """
    claimed = await session.execute(
        update(Generation)
        .where(
            Generation.id == gen_id,
            Generation.status.not_in(sorted(TERMINAL_STATUSES)),
        )
        .values(**values)
        .returning(Generation.id)
    )
    if claimed.scalar_one_or_none() is None:
        await session.rollback()
        _jobs._log.warning(skip_log_event, generation_id=str(gen_id), **skip_log_fields)
        return False
    # 守卫命中后同步 in-memory 对象；commit 的冗余 flush 写相同值，且在持有行锁的
    # 同一事务内，安全。
    for key, value in values.items():
        setattr(gen, key, value)
    await session.commit()
    return True


async def _publish_running_progress(channel: str, event_bus: Any, progress: float | None) -> None:
    """轮询拿到 running 状态：向 SSE 推一条 progress 事件供 UI 展示。"""
    await event_bus.publish(
        channel,
        Event(type="status", payload={"state": "running", "progress": progress}),
    )


async def _publish_transient_upstream_warning(
    channel: str,
    event_bus: Any,
    exc: ProviderError,
    *,
    generation_id: uuid.UUID,
    model_id: str,
    attempt: int,
) -> None:
    """轮询遇到可重试上游错误：向 SSE 推一条 running 状态，把错误信息透出供 UI 显示。"""
    error_message = _truncate_error_message(exc.message)
    _jobs._log.warning(
        "generation_upstream_warning",
        generation_id=str(generation_id),
        model_id=model_id,
        attempt=attempt,
        error_code=exc.error_code,
        error_message=error_message,
    )
    await event_bus.publish(
        channel,
        Event(
            type="status",
            payload={
                "state": "running",
                "progress": None,
                "error_code": exc.error_code,
                "error_message": error_message,
            },
        ),
    )


async def _publish_user_notification(
    event_bus: Any,
    gen: Generation,
    *,
    status: Literal["succeeded", "failed"],
    asset_ids: Sequence[uuid.UUID | str],
    first_thumbnail_key: str | None,
    error_code: str | None,
    error_message: str | None,
) -> None:
    """终态时向 user:{owner_id}:notifications channel publish 一份派生事件。

    succeeded 时同时 fan-out 到 DISCOVER_EVENTS_CHANNEL,每张 asset 推一条
    asset_added 让全员发现页 chip 跳动。failed / 零 asset / audio / text /
    画布作品不 fan-out(它们都不进发现页,feed 谓词本来就排除,fan-out 会让 stats
    chips 计数漂移——使用说明 §5.1/spec §6.1;画布见画布 spec §8)。

    任何异常都被吞掉并 log——不允许通知失败影响 generation 状态写入。
    """
    if gen.kind == "text_to_image":
        category = "image"
    elif gen.kind == "digital_human":
        category = "digital_human"
    elif gen.kind == "text_to_speech":
        category = "audio"
    elif gen.kind == "text_generation":
        category = "text"
    else:
        category = "video"
    try:
        notification = GenerationCompletedNotification(
            generation_id=gen.id,
            owner_user_id=gen.user_id,
            kind=category,
            model_id=gen.model_id,
            status=status,
            asset_ids=[uuid.UUID(str(a)) for a in asset_ids],
            first_thumbnail_key=first_thumbnail_key,
            error_code=error_code,
            error_message=error_message,
            completed_at=gen.completed_at or datetime.now(UTC),
            canvas_node_run_id=gen.canvas_node_run_id,
        )
        event_type = "generation_completed" if status == "succeeded" else "generation_failed"
        await event_bus.publish(
            f"user:{gen.user_id}:notifications",
            Event(type=event_type, payload=notification.model_dump(mode="json")),
        )
    except Exception as exc:  # pragma: no cover - 兜底防御
        log.warning("user notification publish failed: %s", exc)

    # ---- discover 全员 channel fan-out ----
    # 画布作品不进发现页，fan-out 会让统计漂移（spec §8）；用户自己的完成通知在上面已照发。
    from_canvas = gen.canvas_node_run_id is not None
    if status != "succeeded" or not asset_ids or category in ("audio", "text") or from_canvas:
        return
    payload = {"category": category, "model_id": gen.model_id}
    try:
        for _ in asset_ids:
            await event_bus.publish(
                DISCOVER_EVENTS_CHANNEL,
                Event(type="asset_added", payload=payload),
            )
    except Exception as exc:  # pragma: no cover
        log.warning("discover fanout publish failed: %s", exc)

    # discover_service.get_stats 有 60s TTL 缓存;主动失效让本次 mutation 后
    # 下次读立即重算,避免前端 onAssetDeleted / 实时 chip 校准拿到滞后计数。
    # event_bus 是 RedisEventBus 时其 `_client` 就是共享 redis 客户端
    # (InMemoryEventBus 无此属性,getattr 兜底跳过——单进程/测试环境不缓存)。
    redis_client = getattr(event_bus, "_client", None)
    if redis_client is not None:
        try:
            await redis_client.delete(STATS_CACHE_KEY)
        except Exception as exc:  # pragma: no cover
            log.debug("stats cache invalidate failed: %s", exc)


async def _send_generation_failed_alert(
    session: Any,
    gen: Generation,
    *,
    error_code: str,
    error_message: str,
    response_headers: dict[str, str] | None = None,
    http_status: int | None = None,
    failure_stage: str | None = None,
) -> None:
    """补齐操作人、输入/输出上下文后发一条生成失败 Feishu 告警。

    `alert_generation_failed` 走 façade lookup (`_jobs.alert_generation_failed`)
    让测试 patch "app.workers.jobs.alert_generation_failed" 能拦截。
    详 __init__.py / persist.py 同模式注释。
    被 _record_failure 与 persist._finish_with_result 全败分支共用。
    """
    from app.observability.generation_alert_context import build_generation_alert_context
    from app.providers.ucloud import get_by_logical_id
    from app.settings import get_settings

    # 上下文查询失败时可能 rollback 并 expire 所有 ORM 实例，先快照基础字段，
    # 确保降级告警不再隐式读取 gen 而触发 MissingGreenlet。
    generation_id = str(gen.id)
    kind = gen.kind
    model_id = gen.model_id
    settings = get_settings()
    entry = get_by_logical_id(model_id)
    backend_model_id = entry.backend_model_id if entry is not None else None
    context = await build_generation_alert_context(session, gen, settings=settings)
    if failure_stage is not None:
        context["failure_stage"] = failure_stage
    await _jobs.alert_generation_failed(
        generation_id=generation_id,
        kind=kind,
        model_id=model_id,
        error_code=error_code,
        error_message=error_message,
        settings=settings,
        response_headers=response_headers,
        backend_model_id=backend_model_id,
        http_status=http_status,
        context=context,
    )


async def _record_failure(
    session: Any,
    gen: Generation,
    channel: str,
    event_bus: Any,
    error_code: str,
    error_message: str,
    raw: dict[str, Any] | None,
    response_headers: dict[str, str] | None = None,
    *,
    http_status: int | None = None,
    failure_stage: str | None = None,
) -> dict[str, str]:
    alert_error_message = error_message
    error_message = _truncate_error_message(error_message)
    # rollback 会无条件 expire session 内全部实例，守卫未命中路径上再读 gen.id
    # 会触发同步 lazy-load（async 下 MissingGreenlet）——先抓局部变量。
    gen_id = gen.id
    values: dict[str, Any] = {
        "status": "failed",
        "error_code": error_code,
        "error_message": error_message,
        "completed_at": datetime.now(UTC),
    }
    raw = retain_instruction_diagnostic(gen.provider_response, raw)
    if raw is not None:
        values["provider_response"] = sanitize_provider_response(raw)

    # 终态守卫（同 persist._finish_with_result）：arq 重投双链只允许先到者写终态，
    # 后到者放弃 done / 通知 / 告警——否则会把 succeeded 反向覆盖成 failed。
    if not await claim_terminal_transition(
        session,
        gen,
        gen_id=gen_id,
        values=values,
        skip_log_event="generation_failure_skipped_already_terminal",
        skip_log_fields={"attempted_error_code": error_code},
    ):
        return {"status": "skip"}
    _jobs._log.warning(
        "generation_failed",
        generation_id=str(gen.id),
        kind=gen.kind,
        model_id=gen.model_id,
        error_code=error_code,
        error_message=error_message,
    )
    await event_bus.publish(
        channel,
        Event(
            type="done",
            payload={
                "state": "failed",
                "error_code": error_code,
                "error_message": error_message,
            },
        ),
    )

    await _publish_user_notification(
        event_bus,
        gen,
        status="failed",
        asset_ids=[],
        first_thumbnail_key=None,
        error_code=error_code,
        error_message=error_message,
    )
    await _send_generation_failed_alert(
        session,
        gen,
        error_code=error_code,
        error_message=alert_error_message,
        response_headers=response_headers,
        http_status=http_status,
        failure_stage=failure_stage,
    )
    return {"status": "failed"}
