"""发现页 / 收藏页 feed 共享的「生成作品可见性」WHERE 谓词。

- `discover_visible_where`：发现页口径 = 可见的生成作品 + 不含画布作品（spec §8 / K-7）。
  发现页的 stats 与 feed 必须共用它（spec 2026-05-28 §4.5）。
- `generated_visible_where`：可见的生成作品。收藏页 feed 用它（spec 2026-06-01 favorites
  §7 删除降级），不排除画布作品（D18）。

任何一处本地拷贝谓词都会随时间漂移成「计数与列表对不上」。
"""

from __future__ import annotations

from typing import Any

from app.models import Asset, Generation


def generated_visible_where() -> tuple[Any, Any, Any, Any]:
    """可见 generated asset 的 WHERE 谓词：仅 generated source、image|video kind、
    asset 与 generation 都未软删。调用方查询需已 JOIN generations。
    """
    return (
        Asset.deleted_at.is_(None),
        Asset.source == "generated",
        Asset.kind.in_(("image", "video")),
        Generation.deleted_at.is_(None),
    )


def discover_visible_where() -> tuple[Any, ...]:
    """发现页口径 = 可见的生成作品，且不是画布作品（spec §8 / K-7）。

    发现页 feed / 统计 / 标签与关键词计数 / 语义搜索 / facets / 首页作品墙与灵感墙都用它；
    收藏页与排行榜不用（画布里的图片视频可以收藏、计入排行榜，C1）。
    调用方查询需已 JOIN generations。
    """
    return (*generated_visible_where(), Generation.canvas_node_run_id.is_(None))
