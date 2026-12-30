"""使用统计聚合（F8）。

把「哪个项目 / 哪个团队 / 哪个人」用了多少平台、用在图片/视频/数字人/语音/文本上聚合成只读面板。

口径铁律（spec §0/§4.2）：
- 用量同时返回两套口径：
  - 任务数：Generation 表聚合，含软删记录，不限 status；n=4 批量算 1 任务。
  - 作品数：Asset 表聚合，generated 产物含已删除；n=4 批量最多算 4 件。
- 项目维度用活值 generation.project_id；团队维度用冻结快照
  (creator_primary_team_id, creator_secondary_team_id) 二元组分组。
- 五分类用 generation_category_sql（image/video/digital_human/audio/text）。
- 一次 SQL 用 func.count().filter(...) 同时出 day/week/month/total × 五分类。
- team_admin scope 时加 creator_primary_team_id 过滤；system_admin（scope=None）不加。
- null 维度键归「未指定项目」/「未分配团队」。
- ORDER BY month/week/day/total DESC（+稳定 tiebreak）。

详见 接口约定 §4.2。
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from sqlalchemy import ColumnElement, Select, all_, and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.sql_arrays import uuid_array
from app.models import Asset, Generation, Project, TeamPrimary, TeamSecondary, User
from app.providers.base import GenerationKind
from app.services.asset_service import AssetService
from app.services.discover_service import escape_like
from app.services.display_names import display_name_sql, resolve_display_name
from app.services.generation_service import GenerationService, assemble_generation_outs
from app.services.time_windows import generation_category_sql, shanghai_window_start

Dimension = Literal["project", "team", "user"]

_UNASSIGNED_PROJECT = "未指定项目"
_UNASSIGNED_TEAM = "未分配团队"
_UNASSIGNED_SECONDARY = "未分配二级"

# 用户作品页切换器的范围内成员：每次最多这么多条，按名字搜索（spec §10.4 / §14）
MEMBERS_LIMIT = 50
# 成员搜索词上限：超过直接返回空（同模版库的名称搜索）
MEMBER_QUERY_MAX = 60


class UsageService:
    """三维度（项目 / 团队 / 个人）的 generation 任务聚合。"""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_stats(
        self,
        *,
        dimension: Dimension,
        scope_primary_team_id: uuid.UUID | None,
        now: datetime,
    ) -> dict[str, Any]:
        day = shanghai_window_start("day", now=now)
        week = shanghai_window_start("week", now=now)
        month = shanghai_window_start("month", now=now)
        cat = generation_category_sql()

        where: list[ColumnElement[bool]] = []
        if scope_primary_team_id is not None:
            where.append(Generation.creator_primary_team_id == scope_primary_team_id)

        summary = await self._summary(where, day=day, week=week, month=month, cat=cat)
        rows = await self._rows(dimension, where, day=day, week=week, month=month, cat=cat)

        asset_where = self._asset_where(scope_primary_team_id)
        asset_summary = await self._asset_summary(
            asset_where, day=day, week=week, month=month, cat=cat
        )
        asset_rows = await self._asset_rows(
            dimension, asset_where, day=day, week=week, month=month, cat=cat
        )
        self._merge_asset_counts(rows, asset_rows)
        if dimension == "user":
            rows.extend(await self._zero_output_member_rows(scope_primary_team_id, rows))
        return {
            "dimension": dimension,
            "summary": summary,
            "asset_summary": asset_summary,
            "rows": rows,
        }

    async def get_user_works(
        self,
        *,
        target_user_id: uuid.UUID,
        scope_primary_team_id: uuid.UUID | None,
        kinds: list[GenerationKind] | None,
        project_ids: list[uuid.UUID] | None,
        since: datetime | None,
        before: datetime | None,
        before_id: uuid.UUID | None,
        limit: int,
        asset_service: AssetService,
        generation_service: GenerationService | None = None,
        viewer: User | None = None,
    ) -> dict[str, Any]:
        """管理员查看目标用户作品（generation 维度，keyset 翻页）。

        - 取 target user;不存在 → LookupError(路由 404)。
        - team_admin 范围(scope 非空):target.primary_team_id != scope → PermissionError
          (路由 404 防探测);system_admin(scope=None)看任意用户。
        - 复用 GenerationService.list_generations(owner_id=target, ...) + project_ids 过滤；
          只按仍有存活产物的任务分页，空产出不挤占作品的位置。
        - 装配 output_assets 预览(assemble_generation_outs,与 generations 路由同源)。
          viewer 是查看的管理员：作品来源 canvas_ref 按它算，能只读查看就可直达只读页
          （第 4 批 E8，改第 3 批 D20）。

        generation_service 缺省时按 session 现建一个(list_generations 只用 session,
        不触 settings/registry),让路由层可注入既有实例复用。
        """
        target = (
            await self._session.execute(select(User).where(User.id == target_user_id))
        ).scalar_one_or_none()
        if target is None:
            raise LookupError("user not found")
        if scope_primary_team_id is not None and target.primary_team_id != scope_primary_team_id:
            raise PermissionError("user not in scope")  # 路由 404 防探测

        gen_service = generation_service or self._build_generation_service()
        rows = await gen_service.list_generations(
            owner_id=target_user_id,
            limit=limit,
            before=before,
            before_id=before_id,
            since=since,
            kinds=kinds,
            project_ids=project_ids,
            has_outputs=True,
        )
        generations = await assemble_generation_outs(asset_service, rows, viewer=viewer)

        next_before: datetime | None = None
        next_before_id: str | None = None
        if len(rows) == limit and rows:
            last = rows[-1]
            next_before = last.created_at
            next_before_id = str(last.id)

        user_header = await self._user_header(target)
        return {
            "user": user_header,
            "generations": generations,
            "next_before": next_before,
            "next_before_id": next_before_id,
        }

    def _build_generation_service(self) -> GenerationService:
        # list_generations 是纯 session 查询(不触 settings/registry),给占位实例即可。
        from app.providers.registry import ProviderRegistry
        from app.settings import Settings

        return GenerationService(
            session=self._session,
            settings=Settings.model_construct(),
            registry=ProviderRegistry(),
        )

    async def list_members(
        self, *, scope_primary_team_id: uuid.UUID | None, q: str | None
    ) -> list[dict[str, Any]]:
        """查看者范围内的成员（按当前团队，只列在职；系统管理员 scope=None 为全部、含已停用），
        按名字搜，最多 MEMBERS_LIMIT 条。

        推翻 F8 ADR-7「切换器只列有产能用户」：没有当期消耗的成员也要能查到画布
        （PRD §9 / §11.3）。"""
        needle = (q or "").strip()
        if len(needle) > MEMBER_QUERY_MAX or "\x00" in needle:
            return []
        stmt = self._members_in_scope(scope_primary_team_id)
        if needle:
            like = f"%{escape_like(needle)}%"
            stmt = stmt.where(
                or_(User.name.ilike(like, escape="\\"), User.en_name.ilike(like, escape="\\"))
            )
        stmt = stmt.order_by(display_name_sql(), User.id).limit(MEMBERS_LIMIT)
        rows = (await self._session.execute(stmt)).all()
        return [
            {
                "user_id": r.id,
                "name": resolve_display_name(r.name, r.en_name),
                "search": f"{r.name} {r.en_name}" if r.en_name else r.name,
                "initials": r.initials,
                "primary_team_label": r.primary_team_label,
                "secondary_team_label": r.secondary_team_label,
                "disabled": r.status != "active",
            }
            for r in rows
        ]

    @staticmethod
    def _members_in_scope(scope_primary_team_id: uuid.UUID | None) -> Select[Any]:
        """范围内成员：切换器与个人维度补零行共用。团队管理员 = 当前在本一级团队的在职成员；
        系统管理员（scope=None）为全部、含已停用（停用成员的资源只由系统管理员承接，PRD §9）。"""
        stmt = (
            select(
                User.id,
                User.name,
                User.en_name,
                User.initials,
                User.status,
                TeamPrimary.name.label("primary_team_label"),
                TeamSecondary.name.label("secondary_team_label"),
            )
            .outerjoin(TeamPrimary, TeamPrimary.id == User.primary_team_id)
            .outerjoin(TeamSecondary, TeamSecondary.id == User.secondary_team_id)
        )
        if scope_primary_team_id is not None:
            stmt = stmt.where(
                User.status == "active", User.primary_team_id == scope_primary_team_id
            )
        return stmt

    async def _zero_output_member_rows(
        self, scope_primary_team_id: uuid.UUID | None, rows: list[dict[str, Any]]
    ) -> list[dict[str, Any]]:
        """个人维度：范围内没有生成记录的成员补成全 0 行（PRD §9 / §11.3：没有当期消耗也能
        从「查看作品」进到画布），接在有记录的行之后、按显示名排序；与已有行按 user_id 去重。"""
        listed = [uuid.UUID(r["user_id"]) for r in rows]
        stmt = (
            self._members_in_scope(scope_primary_team_id)
            .where(User.id != all_(uuid_array(listed)))
            .order_by(display_name_sql(), User.id)
        )
        members = (await self._session.execute(stmt)).all()
        zero_counts = dict.fromkeys(
            ("day", "week", "month", "total", "image", "video", "digital_human", "audio", "text"),
            0,
        )
        return [
            {
                "key": str(m.id),
                "label": resolve_display_name(m.name, m.en_name),
                "search": " ".join(p for p in (m.name, m.en_name) if p),
                "sublabel": self._user_team_sublabel(m.primary_team_label, m.secondary_team_label),
                "color": None,
                "badge": m.initials,
                "user_id": str(m.id),
                "disabled": m.status != "active",
                **zero_counts,
                **self._zero_asset_counts(),
            }
            for m in members
        ]

    async def _user_header(self, user: User) -> dict[str, Any]:
        primary_label: str | None = None
        secondary_label: str | None = None
        if user.primary_team_id is not None:
            primary_label = (
                await self._session.execute(
                    select(TeamPrimary.name).where(TeamPrimary.id == user.primary_team_id)
                )
            ).scalar_one_or_none()
        if user.secondary_team_id is not None:
            secondary_label = (
                await self._session.execute(
                    select(TeamSecondary.name).where(TeamSecondary.id == user.secondary_team_id)
                )
            ).scalar_one_or_none()
        return {
            "id": str(user.id),
            "name": resolve_display_name(user.name, user.en_name),
            "initials": user.initials,
            "role": user.role,
            "primary_team_label": primary_label,
            "secondary_team_label": secondary_label,
        }

    async def _summary(
        self,
        where: list[ColumnElement[bool]],
        *,
        day: datetime,
        week: datetime,
        month: datetime,
        cat: Any,
    ) -> dict[str, dict[str, int]]:
        """三个时间窗各自的 总/图/视频/数字人/语音/文本（同 WHERE，不分组）。"""
        windows = {"day": day, "week": week, "month": month}
        cols = []
        for name, start in windows.items():
            in_win = Generation.created_at >= start
            cols.append(func.count().filter(in_win).label(f"{name}_total"))
            for category in ("image", "video", "digital_human", "audio", "text"):
                cols.append(
                    func.count().filter(and_(in_win, cat == category)).label(f"{name}_{category}")
                )
        stmt = select(*cols).select_from(Generation).where(*where)
        row = (await self._session.execute(stmt)).one()
        summary: dict[str, dict[str, int]] = {}
        for name in windows:
            summary[name] = {
                "total": getattr(row, f"{name}_total"),
                "image": getattr(row, f"{name}_image"),
                "video": getattr(row, f"{name}_video"),
                "digital_human": getattr(row, f"{name}_digital_human"),
                "audio": getattr(row, f"{name}_audio"),
                "text": getattr(row, f"{name}_text"),
            }
        return summary

    @staticmethod
    def _asset_where(scope_primary_team_id: uuid.UUID | None) -> list[ColumnElement[bool]]:
        where: list[ColumnElement[bool]] = [
            Asset.source == "generated",
            Asset.kind.in_(("image", "video", "audio", "text")),
        ]
        if scope_primary_team_id is not None:
            where.append(Generation.creator_primary_team_id == scope_primary_team_id)
        return where

    async def _asset_summary(
        self,
        where: list[ColumnElement[bool]],
        *,
        day: datetime,
        week: datetime,
        month: datetime,
        cat: Any,
    ) -> dict[str, dict[str, int]]:
        """三个时间窗各自的作品总/图/视频/数字人/语音/文本。

        使用统计看历史产能，asset 软删不影响已产出事实；参考图 upload 仍排除。
        作品窗口按 Asset.created_at 计算：任务今天发起但明天产出时，作品归明天。
        """
        windows = {"day": day, "week": week, "month": month}
        cols = []
        for name, start in windows.items():
            in_win = Asset.created_at >= start
            cols.append(func.count().filter(in_win).label(f"{name}_total"))
            for category in ("image", "video", "digital_human", "audio", "text"):
                cols.append(
                    func.count().filter(and_(in_win, cat == category)).label(f"{name}_{category}")
                )
        stmt = (
            select(*cols)
            .select_from(Asset)
            .join(Generation, Generation.id == Asset.generation_id)
            .where(*where)
        )
        row = (await self._session.execute(stmt)).one()
        summary: dict[str, dict[str, int]] = {}
        for name in windows:
            summary[name] = {
                "total": getattr(row, f"{name}_total"),
                "image": getattr(row, f"{name}_image"),
                "video": getattr(row, f"{name}_video"),
                "digital_human": getattr(row, f"{name}_digital_human"),
                "audio": getattr(row, f"{name}_audio"),
                "text": getattr(row, f"{name}_text"),
            }
        return summary

    @staticmethod
    def _count_cols(*, day: datetime, week: datetime, month: datetime, cat: Any) -> list[Any]:
        """day/week/month/total + 五分类的条件聚合列（rows 用，按维度 GROUP BY）。"""
        return [
            func.count().label("total"),
            func.count().filter(Generation.created_at >= day).label("day"),
            func.count().filter(Generation.created_at >= week).label("week"),
            func.count().filter(Generation.created_at >= month).label("month"),
            func.count().filter(cat == "image").label("image"),
            func.count().filter(cat == "video").label("video"),
            func.count().filter(cat == "digital_human").label("digital_human"),
            func.count().filter(cat == "audio").label("audio"),
            func.count().filter(cat == "text").label("text"),
        ]

    @staticmethod
    def _asset_count_cols(*, day: datetime, week: datetime, month: datetime, cat: Any) -> list[Any]:
        """作品口径的 day/week/month/total + 五分类条件聚合列。"""
        return [
            func.count().label("asset_total"),
            func.count().filter(Asset.created_at >= day).label("asset_day"),
            func.count().filter(Asset.created_at >= week).label("asset_week"),
            func.count().filter(Asset.created_at >= month).label("asset_month"),
            func.count().filter(cat == "image").label("asset_image"),
            func.count().filter(cat == "video").label("asset_video"),
            func.count().filter(cat == "digital_human").label("asset_digital_human"),
            func.count().filter(cat == "audio").label("asset_audio"),
            func.count().filter(cat == "text").label("asset_text"),
        ]

    async def _rows(
        self,
        dimension: Dimension,
        where: list[ColumnElement[bool]],
        *,
        day: datetime,
        week: datetime,
        month: datetime,
        cat: Any,
    ) -> list[dict[str, Any]]:
        counts = self._count_cols(day=day, week=week, month=month, cat=cat)
        if dimension == "project":
            return await self._rows_project(where, counts)
        if dimension == "team":
            return await self._rows_team(where, counts)
        return await self._rows_user(where, counts)

    async def _asset_rows(
        self,
        dimension: Dimension,
        where: list[ColumnElement[bool]],
        *,
        day: datetime,
        week: datetime,
        month: datetime,
        cat: Any,
    ) -> dict[str | None, dict[str, int]]:
        counts = self._asset_count_cols(day=day, week=week, month=month, cat=cat)
        if dimension == "project":
            return await self._asset_rows_project(where, counts)
        if dimension == "team":
            return await self._asset_rows_team(where, counts)
        return await self._asset_rows_user(where, counts)

    async def _rows_project(
        self, where: list[ColumnElement[bool]], counts: list[Any]
    ) -> list[dict[str, Any]]:
        # 排序在 Python 层做（活跃度键 + 稳定 tiebreak），见 _sort_rows。
        stmt = (
            select(
                Generation.project_id.label("key"),
                Project.name.label("name"),
                Project.color.label("color"),
                *counts,
            )
            .select_from(Generation)
            .outerjoin(Project, Project.id == Generation.project_id)
            .where(*where)
            .group_by(Generation.project_id, Project.name, Project.color)
        )
        rows = (await self._session.execute(stmt)).all()
        result = [
            {
                "key": str(r.key) if r.key is not None else None,
                "label": r.name if r.name is not None else _UNASSIGNED_PROJECT,
                "sublabel": None,
                "color": r.color,
                "badge": None,
                "user_id": None,
                **self._counts_dict(r),
            }
            for r in rows
        ]
        return self._sort_rows(result)

    async def _rows_team(
        self, where: list[ColumnElement[bool]], counts: list[Any]
    ) -> list[dict[str, Any]]:
        stmt = (
            select(
                Generation.creator_primary_team_id.label("p_id"),
                Generation.creator_secondary_team_id.label("s_id"),
                TeamPrimary.name.label("p_name"),
                TeamPrimary.color.label("p_color"),
                TeamSecondary.name.label("s_name"),
                TeamSecondary.color.label("s_color"),
                *counts,
            )
            .select_from(Generation)
            .outerjoin(TeamPrimary, TeamPrimary.id == Generation.creator_primary_team_id)
            .outerjoin(TeamSecondary, TeamSecondary.id == Generation.creator_secondary_team_id)
            .where(*where)
            .group_by(
                Generation.creator_primary_team_id,
                Generation.creator_secondary_team_id,
                TeamPrimary.name,
                TeamPrimary.color,
                TeamSecondary.name,
                TeamSecondary.color,
            )
        )
        rows = (await self._session.execute(stmt)).all()
        result = []
        for r in rows:
            key = self._team_key(r.p_id, r.s_id)
            result.append(
                {
                    "key": key,
                    "label": self._team_label(r.p_name, r.s_name, r.p_id),
                    "sublabel": r.p_name if r.p_name is not None else None,
                    "color": r.s_color or r.p_color,
                    "badge": None,
                    "user_id": None,
                    **self._counts_dict(r),
                }
            )
        return self._sort_rows(result)

    async def _rows_user(
        self, where: list[ColumnElement[bool]], counts: list[Any]
    ) -> list[dict[str, Any]]:
        cur_primary = TeamPrimary.__table__.alias("cur_primary")
        cur_secondary = TeamSecondary.__table__.alias("cur_secondary")
        stmt = (
            select(
                Generation.user_id.label("key"),
                User.name.label("name"),
                User.en_name.label("en_name"),
                User.initials.label("initials"),
                User.status.label("status"),
                cur_primary.c.name.label("p_name"),
                cur_secondary.c.name.label("s_name"),
                *counts,
            )
            .select_from(Generation)
            .join(User, User.id == Generation.user_id)
            .outerjoin(cur_primary, cur_primary.c.id == User.primary_team_id)
            .outerjoin(cur_secondary, cur_secondary.c.id == User.secondary_team_id)
            .where(*where)
            .group_by(
                Generation.user_id,
                User.name,
                User.en_name,
                User.initials,
                User.status,
                cur_primary.c.name,
                cur_secondary.c.name,
            )
        )
        rows = (await self._session.execute(stmt)).all()
        result = [
            {
                "key": str(r.key),
                # 展示英文优先（全系统口径）；search 同时含中英文名供前端搜索两边都命中。
                "label": resolve_display_name(r.name, r.en_name),
                "search": " ".join(p for p in (r.name, r.en_name) if p),
                "sublabel": self._user_team_sublabel(r.p_name, r.s_name),
                "color": None,
                "badge": r.initials,
                "user_id": str(r.key),
                "disabled": r.status != "active",
                **self._counts_dict(r),
            }
            for r in rows
        ]
        return self._sort_rows(result)

    async def _asset_rows_project(
        self, where: list[ColumnElement[bool]], counts: list[Any]
    ) -> dict[str | None, dict[str, int]]:
        stmt = (
            select(Generation.project_id.label("key"), *counts)
            .select_from(Asset)
            .join(Generation, Generation.id == Asset.generation_id)
            .where(*where)
            .group_by(Generation.project_id)
        )
        rows = (await self._session.execute(stmt)).all()
        return {str(r.key) if r.key is not None else None: self._asset_counts_dict(r) for r in rows}

    async def _asset_rows_team(
        self, where: list[ColumnElement[bool]], counts: list[Any]
    ) -> dict[str | None, dict[str, int]]:
        stmt = (
            select(
                Generation.creator_primary_team_id.label("p_id"),
                Generation.creator_secondary_team_id.label("s_id"),
                *counts,
            )
            .select_from(Asset)
            .join(Generation, Generation.id == Asset.generation_id)
            .where(*where)
            .group_by(Generation.creator_primary_team_id, Generation.creator_secondary_team_id)
        )
        rows = (await self._session.execute(stmt)).all()
        return {self._team_key(r.p_id, r.s_id): self._asset_counts_dict(r) for r in rows}

    async def _asset_rows_user(
        self, where: list[ColumnElement[bool]], counts: list[Any]
    ) -> dict[str | None, dict[str, int]]:
        stmt = (
            select(Generation.user_id.label("key"), *counts)
            .select_from(Asset)
            .join(Generation, Generation.id == Asset.generation_id)
            .where(*where)
            .group_by(Generation.user_id)
        )
        rows = (await self._session.execute(stmt)).all()
        return {str(r.key): self._asset_counts_dict(r) for r in rows}

    # ---- helpers ----

    @staticmethod
    def _counts_dict(r: Any) -> dict[str, int]:
        return {
            "day": r.day,
            "week": r.week,
            "month": r.month,
            "total": r.total,
            "image": r.image,
            "video": r.video,
            "digital_human": r.digital_human,
            "audio": r.audio,
            "text": r.text,
        }

    @staticmethod
    def _asset_counts_dict(r: Any) -> dict[str, int]:
        return {
            "asset_day": r.asset_day,
            "asset_week": r.asset_week,
            "asset_month": r.asset_month,
            "asset_total": r.asset_total,
            "asset_image": r.asset_image,
            "asset_video": r.asset_video,
            "asset_digital_human": r.asset_digital_human,
            "asset_audio": r.asset_audio,
            "asset_text": r.asset_text,
        }

    @classmethod
    def _zero_asset_counts(cls) -> dict[str, int]:
        return {
            "asset_day": 0,
            "asset_week": 0,
            "asset_month": 0,
            "asset_total": 0,
            "asset_image": 0,
            "asset_video": 0,
            "asset_digital_human": 0,
            "asset_audio": 0,
            "asset_text": 0,
        }

    @classmethod
    def _merge_asset_counts(
        cls, rows: list[dict[str, Any]], asset_rows: dict[str | None, dict[str, int]]
    ) -> None:
        for row in rows:
            row.update(asset_rows.get(row["key"], cls._zero_asset_counts()))

    @staticmethod
    def _sort_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        # month → week → day → total DESC；稳定 tiebreak 按 label 再按 key ASC。
        return sorted(
            rows,
            key=lambda r: (
                -r["month"],
                -r["week"],
                -r["day"],
                -r["total"],
                r["label"] or "",
                r["key"] or "",
            ),
        )

    @staticmethod
    def _team_key(p_id: uuid.UUID | None, s_id: uuid.UUID | None) -> str | None:
        if p_id is None and s_id is None:
            return None
        return f"{p_id or ''}|{s_id or ''}"

    @staticmethod
    def _team_label(p_name: str | None, s_name: str | None, p_id: uuid.UUID | None) -> str:
        if p_id is None:
            return _UNASSIGNED_TEAM
        primary = p_name or _UNASSIGNED_TEAM
        secondary = s_name or _UNASSIGNED_SECONDARY
        return f"{primary} / {secondary}"

    @staticmethod
    def _user_team_sublabel(p_name: str | None, s_name: str | None) -> str | None:
        if p_name is None and s_name is None:
            return None
        if s_name is None:
            return p_name
        if p_name is None:
            return s_name
        return f"{p_name} / {s_name}"
