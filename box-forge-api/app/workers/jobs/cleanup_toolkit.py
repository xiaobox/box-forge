"""cleanup_toolkit_sprite_runs — 删除超过保留期的精灵拆分 US3 结果对象。

精灵拆分无状态、不落库，故按对象 LastModified age 全前缀扫描清理。
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from app.observability.logging import get_logger
from app.settings import get_settings

logger = get_logger(__name__)

_TOOLKIT_SPRITE_PREFIX = "toolkit/sprite/"


async def cleanup_toolkit_sprite_runs(ctx: dict[str, Any]) -> dict[str, Any]:
    storage = ctx["storage"]
    settings = get_settings()
    cutoff = datetime.now(UTC) - timedelta(days=settings.sprite_retention_days)

    objects = await storage.list_objects(_TOOLKIT_SPRITE_PREFIX)
    deleted = 0
    for key, last_modified in objects:
        lm = last_modified
        if lm.tzinfo is None:
            lm = lm.replace(tzinfo=UTC)
        if lm < cutoff:
            await storage.delete_object(key)
            deleted += 1

    logger.info("cleanup_toolkit_sprite_runs", total=len(objects), deleted=deleted)
    return {"total": len(objects), "deleted": deleted}
