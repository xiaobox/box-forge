"""cleanup_deleted_asset — 已软删 asset 的存储对象清理。独立,不被其他模块调用。"""

from __future__ import annotations

import logging
import uuid
from typing import Any

from arq.worker import Retry
from sqlalchemy import delete, select

from app.models import Asset, Favorite

log = logging.getLogger(__name__)

_RETRY_DEFER_SECONDS = 60


async def cleanup_deleted_asset(ctx: dict[str, Any], asset_id: str) -> dict[str, Any]:
    """清理已软删 asset 的存储对象（不删 row）。

    幂等：缺失 key 上游静默成功；任一 key 删除失败抛 Retry 让 arq 重新入队
    （删除幂等，重跑安全；受 worker max_tries 默认 5 限制）。
    防御：deleted_at 为 None 时直接 return（理论不应进入此分支）。
    """
    session_factory = ctx["session_factory"]
    storage = ctx["storage"]

    async with session_factory() as session:
        asset = (
            await session.execute(select(Asset).where(Asset.id == uuid.UUID(asset_id)))
        ).scalar_one_or_none()
        if asset is None:
            log.warning("cleanup: asset %s not found", asset_id)
            return {"status": "missing"}
        if asset.deleted_at is None:
            log.warning("cleanup called on non-deleted asset %s", asset_id)
            return {"status": "not_deleted"}

        # 删存储对象:原图 + thumb + card。key 取「列值 ∪ 确定性后缀推导」并集
        # 去重——派生物 key 构造与 persist._persist_asset_derivative / backfill
        # 一致(<storage_key 去扩展名>.thumb.jpg / .card.webp)。persist「put 成功
        # 但 UPDATE 列失败」时列为 NULL 而对象已落盘,只信列值会永久泄漏;
        # 推导出的 key 不存在时删除是幂等成功(S3/MinIO/US3 对缺失 key 返 204)。
        stem = asset.storage_key.rsplit(".", 1)[0]
        candidate_keys = [
            asset.storage_key,
            asset.thumbnail_storage_key,
            asset.card_preview_storage_key,
            f"{stem}.thumb.jpg",
            f"{stem}.card.webp",
        ]
        keys = list(dict.fromkeys(key for key in candidate_keys if key))
        deleted = 0
        failed = 0
        for key in keys:
            try:
                await storage.delete_object(key)
                deleted += 1
            except Exception as exc:
                log.warning("cleanup: delete_object failed for key=%s: %s", key, exc)
                failed += 1

        # 收藏行清理放在 Retry 判定之前:即便本轮要重试也先清掉(幂等,重跑安全)。
        # 失败仅 warn 不阻断（读路径已 join 过滤 deleted_at，不会出死链）。
        try:
            await session.execute(delete(Favorite).where(Favorite.asset_id == asset.id))
            await session.commit()
        except Exception as exc:
            log.warning("cleanup: delete favorites failed for asset=%s: %s", asset_id, exc)

        if failed:
            # 普通异常 arq 不重试(直接标 failed 完事),必须抛 Retry 才会重新
            # 入队——否则 US3 瞬时故障 = 对象永久泄漏。
            log.warning(
                "cleanup: %d/%d delete failed for asset %s; scheduling retry",
                failed,
                len(keys),
                asset_id,
            )
            raise Retry(defer=_RETRY_DEFER_SECONDS)

        return {"status": "done", "deleted": deleted, "failed": failed}
