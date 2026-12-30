"""admin/usage IO schemas（F8）。

spec §4.4。三维度统计 + 用户作品页的契约。计数口径见 usage_service.py。
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.schemas.generation import GenerationOut

Dimension = Literal["project", "team", "user"]


class UsagePeriodCount(BaseModel):
    """一个时间窗（今日/本周/本月）的总/图/视频/数字人/语音/文本拆分。"""

    total: int
    image: int
    video: int
    digital_human: int
    audio: int
    # 默认 0：兼容滚动发版期间 60 秒 Redis 缓存里旧副本写的 JSON
    text: int = 0


class UsageSummary(BaseModel):
    day: UsagePeriodCount
    week: UsagePeriodCount
    month: UsagePeriodCount


class UsageRow(BaseModel):
    key: str | None  # project_id / "primary|secondary" / user_id（null=未分配聚合行）
    label: str
    # 仅 dimension=user 非空：中英文名拼接，供前端切换器中英双名搜索（label 已英文优先）。
    search: str | None = None
    sublabel: str | None
    color: str | None
    badge: str | None  # 排名标签内文字（用户 initials 等），可空
    user_id: str | None  # 仅 dimension=user 非空，给「查看作品」
    # 仅 dimension=user 有意义：成员已停用（默认假，兼容 60 秒缓存里旧副本写的 JSON）
    disabled: bool = False
    day: int
    week: int
    month: int
    total: int
    image: int
    video: int
    digital_human: int
    audio: int
    text: int = 0
    asset_day: int
    asset_week: int
    asset_month: int
    asset_total: int
    asset_image: int
    asset_video: int
    asset_digital_human: int
    asset_audio: int
    asset_text: int = 0


class UsageStatsOut(BaseModel):
    dimension: Dimension
    # summary / rows 顶层旧字段是历史任务数口径；asset_summary / asset_* 是历史产出作品数口径。
    summary: UsageSummary
    asset_summary: UsageSummary
    rows: list[UsageRow]


class UserWorksUser(BaseModel):
    id: str
    name: str
    initials: str | None
    role: str
    primary_team_label: str | None
    secondary_team_label: str | None


class UserWorksOut(BaseModel):
    user: UserWorksUser
    generations: list[GenerationOut]
    next_before: datetime | None  # keyset 续传
    next_before_id: str | None


class UsageMemberOut(BaseModel):
    """用户作品页切换器的成员（第 4 批 spec §10.4：没有当期消耗的成员也能查到）。"""

    user_id: uuid.UUID
    name: str
    # name + en_name，前端本地过滤用（同 UsageRow.search 口径）
    search: str
    initials: str | None = None
    primary_team_label: str | None = None
    secondary_team_label: str | None = None
    # 已停用（只有系统管理员的范围会列出停用成员）
    disabled: bool = False


class UsageMembersOut(BaseModel):
    items: list[UsageMemberOut]
