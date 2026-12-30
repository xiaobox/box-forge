"""POST /api/v1/logs/frontend：接收前端 console.error / ErrorBoundary 上报。

设计：
- 鉴权必须登录（防匿名垃圾 + 关联到用户）
- frontend_log_reporting_enabled=False 时整段 503，避免误以为在收集
- 限流：单用户 60 条/分钟，in-process dict（重启清零，够防 SDK 暴刷）
- 写 structlog source=frontend，promtail 自动捕到 Loki
- 不写 DB，不进 SSE 总线——纯日志通路
"""

from __future__ import annotations

import time
import uuid
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, HTTPException, status

from app.deps import get_settings_dep, require_browser_user
from app.models import User
from app.observability.error_alerts import alert_frontend_error
from app.observability.logging import get_logger
from app.schemas.logs import FrontendLogAck, FrontendLogIn
from app.settings import Settings

logger = get_logger("frontend")
router = APIRouter(prefix="/logs", tags=["logs"])

# 滑窗限流：user_id → deque[timestamp]
_RATE_LIMIT = 60  # 条
_WINDOW_SECONDS = 60  # 秒
# maxlen 跟 _RATE_LIMIT 对齐：_allow 在拒绝前不 append，deque 永远 ≤ _RATE_LIMIT；
# maxlen 作为内存上限保险（防 bug 退化时无限增长）
_recent: dict[uuid.UUID, deque[float]] = defaultdict(lambda: deque(maxlen=_RATE_LIMIT))


def _allow(user_id: uuid.UUID) -> bool:
    now = time.monotonic()
    bucket = _recent[user_id]
    while bucket and now - bucket[0] > _WINDOW_SECONDS:
        bucket.popleft()
    if len(bucket) >= _RATE_LIMIT:
        return False
    bucket.append(now)
    return True


@router.post("/frontend", response_model=FrontendLogAck, status_code=status.HTTP_202_ACCEPTED)
async def report_frontend_log(
    body: FrontendLogIn,
    user: User = Depends(require_browser_user),
    settings: Settings = Depends(get_settings_dep),
) -> FrontendLogAck:
    if not settings.frontend_log_reporting_enabled:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="frontend log reporting disabled",
        )
    if not _allow(user.id):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            detail="frontend log rate limited (60/min/user)",
        )

    logger.info(
        body.message,
        source="frontend",
        level=body.level,
        user_id=str(user.id),
        stack=body.stack,
        # 字段重命名：body.url → page_url 避免与 Loki 自动注入的 access log url 冲突
        page_url=body.url,
        user_agent=body.user_agent,
        # body.context → ctx 简短化 + 跟 access log context 区分
        ctx=body.context or {},
    )
    if body.level == "error":
        await alert_frontend_error(payload=body, user=user, settings=settings)
    return FrontendLogAck(status="accepted")
