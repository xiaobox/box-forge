"""用户展示名统一口径：英文名优先，没有则回落默认名（多为中文）。

飞书 user_info 的 name 按登录者自身语言设置解析，导致存量 name 中英混杂；
en_name 是飞书英文名。展示一律走这里，保证全系统口径一致（顶栏 / 管理中心 /
发现页作者 / 排行榜 / 用户作品页 / 风格库作者）。搜索仍按 name + en_name 双名匹配。
"""

from __future__ import annotations

from sqlalchemy import ColumnElement, func

from app.models import User


def resolve_display_name(name: str, en_name: str | None) -> str:
    """Python 侧投影：en_name 非空则用它，否则回落 name。"""
    return en_name or name


def display_name_sql() -> ColumnElement[str]:
    """SQL 侧投影：COALESCE(NULLIF(en_name, ''), name)，与 resolve_display_name 等价。"""
    return func.coalesce(func.nullif(User.en_name, ""), User.name)
