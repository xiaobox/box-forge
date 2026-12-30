"""管理中心 header 概览统计。"""

from __future__ import annotations

from pydantic import BaseModel


class AdminStatsOut(BaseModel):
    """管理中心顶栏 chips 计数。

    口径：
      - project_count：status='active' 的项目数（归档项目不计）
      - primary_team_count / secondary_team_count：一级 / 二级团队全量
      - user_count：用户全量（与用户管理列表 total 同口径）
      - model_count：平台 enabled 模型全集（未过 F7，对齐 admin 视角的 /models 全集）
    """

    project_count: int
    primary_team_count: int
    secondary_team_count: int
    user_count: int
    model_count: int
