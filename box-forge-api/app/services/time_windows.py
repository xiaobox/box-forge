"""共享时间窗 + generation 五分类。

排行榜（discover_service）、使用统计（usage_service）共享同一套「按 Asia/Shanghai
自然日/周/月算窗口起点」与「generation.kind → 五大分类（图片 / 视频 / 数字人 / 语音 / 文本）」
逻辑，抽到本模块避免两份漂移。

详见 接口约定 §4.1。
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from zoneinfo import ZoneInfo

from sqlalchemy import case

from app.models import Generation

# 单租户内部工具时区固定。窗口查询统一在 UTC 比较，起点按 Asia/Shanghai 自然周期算。
SHANGHAI_TZ = ZoneInfo("Asia/Shanghai")


def shanghai_window_start(period: Literal["day", "week", "month"], *, now: datetime) -> datetime:
    """按 Asia/Shanghai 自然日/周(周一起)/月算窗口起点，返回 UTC tz-aware datetime。"""
    local = now.astimezone(SHANGHAI_TZ)
    if period == "day":
        start_local = local.replace(hour=0, minute=0, second=0, microsecond=0)
    elif period == "week":
        monday = local - timedelta(days=local.weekday())  # 周一为周首
        start_local = monday.replace(hour=0, minute=0, second=0, microsecond=0)
    else:  # month
        start_local = local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return start_local.astimezone(UTC)


def generation_category_sql() -> Any:
    """Generation.kind → 五个互斥大分类 (image / video / digital_human / audio / text)。

    数字人产物 asset.kind 仍是 video（媒体类型），分类维度独立按 generation.kind。
    语音生成（text_to_speech）归 audio 桶、文本生成（text_generation）归 text 桶，
    都不落入 else→video 兜底。
    """
    return case(
        (Generation.kind == "text_to_image", "image"),
        (Generation.kind == "digital_human", "digital_human"),
        (Generation.kind == "text_to_speech", "audio"),
        (Generation.kind == "text_generation", "text"),
        else_="video",
    )
