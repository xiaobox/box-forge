"""cleanup_stale_tts_previews — 删除超过保留期的 TTS 试听 US3 对象。

试听音频无状态、不落库，按对象 LastModified age 全前缀扫描清理（镜像 cleanup_toolkit）。
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from app.observability.logging import get_logger
from app.settings import get_settings

logger = get_logger(__name__)

_TTS_PREVIEW_PREFIX = "tts-previews/"


async def cleanup_stale_tts_previews(ctx: dict[str, Any]) -> dict[str, Any]:
    storage = ctx["storage"]
    settings = get_settings()
    cutoff = datetime.now(UTC) - timedelta(days=settings.tts_preview_retention_days)

    objects = await storage.list_objects(_TTS_PREVIEW_PREFIX)
    deleted = 0
    for key, last_modified in objects:
        lm = last_modified
        if lm.tzinfo is None:
            lm = lm.replace(tzinfo=UTC)
        if lm < cutoff:
            await storage.delete_object(key)
            deleted += 1

    logger.info("cleanup_stale_tts_previews", total=len(objects), deleted=deleted)
    return {"total": len(objects), "deleted": deleted}
