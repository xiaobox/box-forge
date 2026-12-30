"""资产服务：当前只覆盖「为前端直传生成预签名 URL」。

未来 Phase 会扩展：worker 上传产物、获取下载 URL、列表查询、删除等。
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import os
import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal, cast

from sqlalchemy import Select, any_, func, select, tuple_
from sqlalchemy import update as _upd
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.canvas.sql_arrays import uuid_array
from app.core.upload_limits import (
    IMAGE_UPLOAD_MIME_TYPES,
    MAX_AUDIO_UPLOAD_BYTES,
    MAX_AVATAR_AUDIO_UPLOAD_BYTES,
    MAX_AVATAR_IMAGE_UPLOAD_BYTES,
    MAX_IMAGE_UPLOAD_BYTES,
    MAX_VIDEO_UPLOAD_BYTES,
    STRICT_JPEG_PNG_IMAGE_MIME_TYPES,
)
from app.infra.object_storage import ObjectStorage
from app.models import Asset, Favorite, Generation, User
from app.models.project import Project
from app.models.team import TeamPrimary, TeamSecondary
from app.schemas.asset import (
    AssetAudioCandidateOut,
    AssetDownloadUrlOut,
    AssetPreviewOut,
    AssetReferenceCandidateOut,
    AssetTextOut,
    AssetVideoCandidateOut,
)
from app.services.asset_card import derived_media_url, resolve_project_icon_urls
from app.services.canvas_ref import load_canvas_refs
from app.services.text_assets import can_view_text_asset
from app.settings import Settings

ALLOWED_IMAGE_MIMES = frozenset(IMAGE_UPLOAD_MIME_TYPES)
ALLOWED_AVATAR_IMAGE_MIMES = frozenset(STRICT_JPEG_PNG_IMAGE_MIME_TYPES)
# Kling-O3 上游视频参考支持 MP4/MOV;.mov 标准 MIME 是 video/quicktime
# (spec 使用说明 §4.2)
ALLOWED_VIDEO_MIMES = frozenset({"video/mp4", "video/quicktime"})
# Vidu/LipSync 音频驱动支持 wav/mp3/wma/m4a/aac/ogg。浏览器/系统对同一扩展名
# 可能给不同 MIME（如 .m4a → audio/mp4 或 audio/x-m4a），这里按常见值兜底。
ALLOWED_AUDIO_MIMES = frozenset(
    {
        "audio/wav",
        "audio/x-wav",
        "audio/mpeg",
        "audio/mp3",
        "audio/x-m4a",
        "audio/mp4",
        "audio/aac",
        "audio/ogg",
        "audio/x-ms-wma",
    }
)
ALLOWED_AVATAR_AUDIO_MIMES = frozenset(
    {
        "audio/wav",
        "audio/x-wav",
        "audio/mpeg",
        "audio/mp3",
        "audio/x-m4a",
        "audio/mp4",
        "audio/aac",
    }
)
MAX_UPLOAD_BYTES = MAX_IMAGE_UPLOAD_BYTES  # Backward-compatible local alias.
# 上游 Kling-O3 video_list 单段视频 ≤200MB(spec §4.2);US3 单 PutObject 上限 5GB,
# 200MB 是上游协议限制不是 US3 限制
MIN_REFERENCE_VIDEO_SECONDS = 3.0
MAX_REFERENCE_VIDEO_SECONDS = 10.0
DEFAULT_URL_TTL_SECONDS = 3600
_CANONICAL_IMAGE_EXTENSION_BY_MIME: dict[str, str] = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/bmp": ".bmp",
    "image/gif": ".gif",
    "image/tiff": ".tiff",
}


def _canonicalize_image_filename(filename: str, mime_type: str) -> str:
    """Keep object URL suffix aligned with the declared image MIME.

    Some upstream video models validate the URL suffix instead of decoding the
    object first. JFIF is valid JPEG bytes, so normalizing ``.jfif`` to ``.jpg``
    is lossless and avoids forcing users to transcode the image.
    """
    extension = _CANONICAL_IMAGE_EXTENSION_BY_MIME[mime_type]
    stem, _old_extension = os.path.splitext(filename)
    return f"{stem.rstrip('.') or 'unnamed'}{extension}"


async def _maybe_derived_media_url(
    storage: ObjectStorage, *, key: str | None, api_path: str
) -> str | None:
    """无 storage_key（没生成派生图）时保持 None；否则走 derived_media_url 三态切换。"""
    if key is None:
        return None
    return await derived_media_url(storage, key=key, api_path=api_path)


@dataclass
class UploadUrlResult:
    asset_id: uuid.UUID
    upload_url: str
    storage_key: str
    expires_in: int


@dataclass
class BatchDeleteResult:
    """Outcome of AssetService.batch_delete_assets.

    deleted: 本次新软删的 owner 资产(此前 deleted_at IS NULL)
    already_deleted: owner 资产但调用前已是软删态(幂等返回,不重新 enqueue 任何副作用)
    not_found: 整体"看不到"的 id 集合 —— 含真实不存在 + 他人拥有(对外不区分,防 id 探测)
    """

    deleted: list[uuid.UUID]
    already_deleted: list[uuid.UUID]
    not_found: list[uuid.UUID]


@dataclass(frozen=True)
class ReferenceCursor:
    created_at: datetime
    asset_id: uuid.UUID


def encode_reference_cursor(c: ReferenceCursor) -> str:
    raw = f"{c.created_at.isoformat()}|{c.asset_id}".encode("ascii")
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def decode_reference_cursor(s: str) -> ReferenceCursor:
    pad = "=" * (-len(s) % 4)
    try:
        raw = base64.urlsafe_b64decode(s + pad).decode("ascii")
    except (binascii.Error, UnicodeDecodeError) as exc:
        raise ValueError(f"cursor base64 decode failed: {exc}") from exc
    if "|" not in raw:
        raise ValueError("cursor missing separator")
    created_at_raw, _, asset_id_raw = raw.partition("|")
    try:
        created_at = datetime.fromisoformat(created_at_raw)
        asset_id = uuid.UUID(asset_id_raw)
    except ValueError as exc:
        raise ValueError(f"invalid cursor: {exc}") from exc
    return ReferenceCursor(created_at=created_at, asset_id=asset_id)


def _text_asset_rows() -> Select[tuple[Asset, uuid.UUID | None]]:
    """读文本作品全文的数据库这一步：未删、是文本，带归属人当前一级团队
    （can_view_text_asset 用）。"""
    return (
        select(Asset, User.primary_team_id)
        .join(User, User.id == Asset.owner_user_id)
        .where(Asset.deleted_at.is_(None), Asset.kind == "text")
    )


class AssetService:
    def __init__(
        self,
        session: AsyncSession,
        settings: Settings,
        storage: ObjectStorage,
    ) -> None:
        self._session = session
        self._settings = settings
        self._storage = storage

    async def create_upload_url(
        self,
        owner_id: uuid.UUID,
        filename: str,
        mime_type: str,
        size_bytes: int,
        *,
        kind: Literal["image", "video", "audio"] = "image",
        purpose: Literal["default", "avatar_image", "avatar_audio", "canvas"] = "default",
        duration_seconds: float | None = None,
        width: int | None = None,
        height: int | None = None,
    ) -> UploadUrlResult:
        if purpose == "avatar_image":
            if kind != "image":
                raise ValueError("purpose=avatar_image requires kind=image")
            allowed = ALLOWED_AVATAR_IMAGE_MIMES
            max_bytes = MAX_AVATAR_IMAGE_UPLOAD_BYTES
        elif purpose == "avatar_audio":
            if kind != "audio":
                raise ValueError("purpose=avatar_audio requires kind=audio")
            allowed = ALLOWED_AVATAR_AUDIO_MIMES
            max_bytes = MAX_AVATAR_AUDIO_UPLOAD_BYTES
        elif kind == "video":
            allowed = ALLOWED_VIDEO_MIMES
            max_bytes = MAX_VIDEO_UPLOAD_BYTES
        elif kind == "audio":
            allowed = ALLOWED_AUDIO_MIMES
            max_bytes = MAX_AUDIO_UPLOAD_BYTES
        else:
            allowed = ALLOWED_IMAGE_MIMES
            max_bytes = MAX_UPLOAD_BYTES
        if mime_type not in allowed:
            raise ValueError(
                f"unsupported mime type for kind={kind}: {mime_type}. allowed: {sorted(allowed)}"
            )
        if size_bytes <= 0 or size_bytes > max_bytes:
            raise ValueError(
                f"invalid size {size_bytes} for kind={kind}; "
                f"must be between 1 and {max_bytes} bytes"
            )
        if duration_seconds is not None and kind not in {"video", "audio"}:
            raise ValueError("duration_seconds is only supported for kind=video/audio")
        if duration_seconds is not None and duration_seconds <= 0:
            raise ValueError("duration_seconds must be positive")
        if (width is not None or height is not None) and kind not in {"image", "video"}:
            raise ValueError("width/height are only supported for kind=image/video")
        if (width is None) ^ (height is None):
            raise ValueError("width and height must be provided together")
        if kind == "video":
            if duration_seconds is None:
                raise ValueError("duration_seconds is required for kind=video")
            # 画布上传节点不套生成页参考视频的 3–10 秒：喂给哪个模型、时长合不合适，运行前按模型检查
            if purpose != "canvas" and not (
                MIN_REFERENCE_VIDEO_SECONDS <= duration_seconds <= MAX_REFERENCE_VIDEO_SECONDS
            ):
                raise ValueError(
                    "reference video duration must be 3-10 seconds; "
                    f"current={duration_seconds:.1f}s"
                )

        sanitized = os.path.basename(filename) or "unnamed"
        # 双保险：basename 在 Linux 已能去掉路径，再剪掉首尾的隐藏点和分隔符
        sanitized = sanitized.lstrip(".").replace("/", "_").replace("\\", "_") or "unnamed"
        if kind == "image":
            sanitized = _canonicalize_image_filename(sanitized, mime_type)

        storage_key = f"uploads/{owner_id}/{uuid.uuid4()}/{sanitized}"

        asset = Asset(
            owner_user_id=owner_id,
            kind=kind,
            mime_type=mime_type,
            size_bytes=size_bytes,
            storage_key=storage_key,
            source="upload",
            duration_seconds=duration_seconds if kind in {"video", "audio"} else None,
            width=width if kind in {"image", "video"} else None,
            height=height if kind in {"image", "video"} else None,
        )
        self._session.add(asset)
        await self._session.commit()
        await self._session.refresh(asset)

        url = await self._storage.create_presigned_upload_url(
            key=storage_key, content_type=mime_type, expires_in=DEFAULT_URL_TTL_SECONDS
        )

        return UploadUrlResult(
            asset_id=asset.id,
            upload_url=url,
            storage_key=storage_key,
            expires_in=DEFAULT_URL_TTL_SECONDS,
        )

    async def get_asset(self, *, owner_id: uuid.UUID, asset_id: uuid.UUID) -> Asset | None:
        result = await self._session.execute(
            select(Asset).where(
                Asset.id == asset_id,
                Asset.owner_user_id == owner_id,
                Asset.deleted_at.is_(None),
            )
        )
        return result.scalar_one_or_none()

    async def create_download_url(
        self, *, asset_id: uuid.UUID, viewer: User | None = None
    ) -> AssetDownloadUrlOut | None:
        """Cross-user download URL.

        本 endpoint **不**做 owner-only check —— Discover lightbox 跨用户复用
        (接口约定 §27 / §53)。内部 100 人工具 +
        asset_id 是 UUID v4 不可枚举,GET URL 允许跨用户。owner-only 只保留给
        DELETE / UPDATE 等破坏性操作。

        文本作品例外：按全文权限判断（text spec §4.3），`viewer=None` 视为无权。
        """
        row = (
            await self._session.execute(
                select(Asset, User.primary_team_id)
                .join(User, User.id == Asset.owner_user_id)
                .where(Asset.id == asset_id, Asset.deleted_at.is_(None))
            )
        ).first()
        if row is None:
            return None
        asset, owner_primary_team_id = row
        if asset.kind == "text" and (
            viewer is None
            or not can_view_text_asset(
                viewer, owner_id=asset.owner_user_id, owner_primary_team_id=owner_primary_team_id
            )
        ):
            return None
        download_url = await self._storage.create_presigned_download_url(
            key=asset.storage_key, expires_in=DEFAULT_URL_TTL_SECONDS
        )
        # Phase C: thumbnail 走稳定 proxy URL (Cache-Control immutable 一年)。
        # 字节内容不变 → URL 不变 → 浏览器永久缓存,跨 session 命中,长 session
        # 不再每 5min 重下相同的 ~30KB JPEG。详见 GET /assets/{id}/thumb 注释。
        thumbnail_url = f"/api/v1/assets/{asset.id}/thumb" if asset.thumbnail_storage_key else None
        card_preview_url = (
            f"/api/v1/assets/{asset.id}/card" if asset.card_preview_storage_key else None
        )
        return AssetDownloadUrlOut(
            download_url=download_url,
            thumbnail_url=thumbnail_url,
            card_preview_url=card_preview_url,
            expires_in=DEFAULT_URL_TTL_SECONDS,
            kind=asset.kind,
            mime_type=asset.mime_type,
            size_bytes=asset.size_bytes,
            width=asset.width,
            height=asset.height,
            duration_seconds=(
                float(asset.duration_seconds) if asset.duration_seconds is not None else None
            ),
        )

    async def get_text_content(self, *, asset_id: uuid.UUID, viewer: User) -> AssetTextOut | None:
        """文本作品全文。无权 / 不存在 / 已删 / 非文本都返回 None（路由统一 404 防探测）。"""
        row = (await self._session.execute(_text_asset_rows().where(Asset.id == asset_id))).first()
        if row is None:
            return None
        asset, owner_primary_team_id = row
        if not can_view_text_asset(
            viewer, owner_id=asset.owner_user_id, owner_primary_team_id=owner_primary_team_id
        ):
            return None
        data = await self._storage.get_object_bytes(asset.storage_key)
        text = data.decode("utf-8", errors="replace")
        meta = asset.extra_metadata or {}
        return AssetTextOut(
            text=text, char_count=len(text), truncated=bool(meta.get("truncated", False))
        )

    async def readable_text_storage_keys(
        self, *, asset_ids: Iterable[uuid.UUID], viewer: User
    ) -> dict[uuid.UUID, str]:
        """get_text_content 数据库这一步的批量版：一次查询（id 列表作一个数组参数，不展开成
        IN (...)），返回 viewer 能读全文的文本作品的存储键；无权 / 不存在 / 已删 / 非文本的不在
        结果里。读正文（对象存储）由调用方做。"""
        ids = list(asset_ids)
        if not ids:
            return {}
        rows = (
            await self._session.execute(_text_asset_rows().where(Asset.id == any_(uuid_array(ids))))
        ).all()
        return {
            asset.id: asset.storage_key
            for asset, owner_primary_team_id in rows
            if can_view_text_asset(
                viewer, owner_id=asset.owner_user_id, owner_primary_team_id=owner_primary_team_id
            )
        }

    async def list_output_asset_previews(
        self,
        *,
        asset_ids: Iterable[uuid.UUID | str],
        viewer: User | None = None,
    ) -> dict[str, AssetPreviewOut]:
        """Batch card preview data for generation lists.

        Library/RecentWorks need stable lightweight media URLs, but not a full
        presigned original URL for every card. Return thumbnail proxy URLs when
        available and only sign original image URLs for legacy assets without a
        thumbnail. Videos without thumbnails intentionally get no preview URL so
        the frontend can show its cheap VIDEO placeholder until the user asks to
        play/open it.

        canvas_ref 按查看者算（归属人可打开编辑页、能只读查看的管理员可打开只读页）；
        不传按「看不了」算。
        """
        normalized = [uuid.UUID(a) if isinstance(a, str) else a for a in asset_ids]
        if not normalized:
            return {}

        rows = (
            await self._session.execute(
                select(
                    Asset.id,
                    Asset.generation_id,
                    Asset.kind,
                    Asset.mime_type,
                    Asset.storage_key,
                    Asset.thumbnail_storage_key,
                    Asset.card_preview_storage_key,
                    Asset.duration_seconds,
                    Asset.project_id,
                    Asset.auto_tags,
                    Asset.keywords,
                    Asset.caption,
                    Asset.extra_metadata,
                    # 团队归因走创作者当前团队(live)，与发现页一致；见 discover_service。
                    User.secondary_team_id.label("creator_secondary_team_id"),
                    User.primary_team_id.label("creator_primary_team_id"),
                    Project.name.label("project_name"),
                    Project.color.label("project_color"),
                    Project.icon_storage_key.label("project_icon_storage_key"),
                    TeamPrimary.name.label("team_name"),
                    TeamPrimary.color.label("team_color"),
                    TeamSecondary.name.label("secondary_team_name"),
                    TeamSecondary.color.label("secondary_team_color"),
                )
                .select_from(Asset)
                .join(User, User.id == Asset.owner_user_id)
                .outerjoin(Project, Project.id == Asset.project_id)
                .outerjoin(TeamPrimary, TeamPrimary.id == User.primary_team_id)
                .outerjoin(TeamSecondary, TeamSecondary.id == User.secondary_team_id)
                .where(
                    Asset.id.in_(normalized),
                    Asset.deleted_at.is_(None),
                )
            )
        ).all()

        count_rows = (
            await self._session.execute(
                select(Favorite.asset_id, func.count().label("fc"))
                .where(Favorite.asset_id.in_(normalized))
                .group_by(Favorite.asset_id)
            )
        ).all()
        fav_counts = {cr.asset_id: cr.fc for cr in count_rows}
        refs = await load_canvas_refs(
            self._session,
            viewer=viewer,
            generation_ids=[r.generation_id for r in rows],
            settings=self._settings,
        )

        icon_memo = await resolve_project_icon_urls(rows, storage=self._storage)

        # 缺 thumbnail 的 image 行才需要签原图 preview_url；先收集去重并行 presign，
        # 再同步组装 previews dict（顺序无关）。
        rows_needing_preview = [
            r for r in rows if r.thumbnail_storage_key is None and r.kind == "image"
        ]
        preview_urls = await asyncio.gather(
            *[
                self._storage.create_presigned_download_url(
                    r.storage_key, expires_in=DEFAULT_URL_TTL_SECONDS
                )
                for r in rows_needing_preview
            ]
        )
        preview_url_by_asset_id = {
            r.id: url for r, url in zip(rows_needing_preview, preview_urls, strict=True)
        }

        # thumb/card 走三态装配（代理现状 / public-read 稳定 / 分桶 presign 备选）；
        # 逐行并行 gather，避免 flag-on 时挨个 await 拖慢整页。
        thumb_urls, card_urls = await asyncio.gather(
            asyncio.gather(
                *[
                    _maybe_derived_media_url(
                        self._storage,
                        key=r.thumbnail_storage_key,
                        api_path=f"/api/v1/assets/{r.id}/thumb",
                    )
                    for r in rows
                ]
            ),
            asyncio.gather(
                *[
                    _maybe_derived_media_url(
                        self._storage,
                        key=r.card_preview_storage_key,
                        api_path=f"/api/v1/assets/{r.id}/card",
                    )
                    for r in rows
                ]
            ),
        )
        thumbnail_url_by_asset_id = {r.id: url for r, url in zip(rows, thumb_urls, strict=True)}
        card_preview_url_by_asset_id = {r.id: url for r, url in zip(rows, card_urls, strict=True)}

        previews: dict[str, AssetPreviewOut] = {}
        for r in rows:
            thumbnail_url = thumbnail_url_by_asset_id[r.id]
            card_preview_url = card_preview_url_by_asset_id[r.id]
            preview_url = thumbnail_url or preview_url_by_asset_id.get(r.id)
            icon_url = (
                icon_memo.get(r.project_icon_storage_key) if r.project_icon_storage_key else None
            )
            text_meta = r.extra_metadata if r.kind == "text" and r.extra_metadata else {}
            text_excerpt = text_meta.get("excerpt") if r.kind == "text" else None
            char_count = text_meta.get("char_count") if r.kind == "text" else None
            previews[str(r.id)] = AssetPreviewOut(
                asset_id=r.id,
                kind=r.kind,
                mime_type=r.mime_type,
                preview_url=preview_url,
                thumbnail_url=thumbnail_url,
                card_preview_url=card_preview_url,
                favorite_count=fav_counts.get(r.id, 0),
                project_id=r.project_id,
                project_name=r.project_name,
                project_color=r.project_color,
                project_icon_url=icon_url,
                creator_secondary_team_id=r.creator_secondary_team_id,
                creator_primary_team_id=r.creator_primary_team_id,
                team_name=r.team_name,
                team_color=r.team_color,
                secondary_team_name=r.secondary_team_name,
                secondary_team_color=r.secondary_team_color,
                duration_seconds=(
                    float(r.duration_seconds) if r.duration_seconds is not None else None
                ),
                auto_tags=list(r.auto_tags) if r.auto_tags else [],
                keywords=list(r.keywords) if r.keywords else [],
                caption=r.caption,
                text_excerpt=text_excerpt if isinstance(text_excerpt, str) else None,
                char_count=char_count if isinstance(char_count, int) else None,
                canvas_ref=refs.get(r.generation_id),
            )
        return previews

    async def _list_generated_candidate_rows(
        self,
        *,
        owner_id: uuid.UUID,
        limit: int,
        cursor: ReferenceCursor | None,
        asset_kind: str,
        columns: Sequence[Any],
        extra_where: Sequence[Any] = (),
    ) -> tuple[Sequence[Any], ReferenceCursor | None]:
        """三个「从作品中选」候选列表共用的查询骨架：本人未删除的 generated asset，按
        (created_at, id) 倒序 keyset 分页。差异只在 asset_kind / 额外谓词 / 选哪些列；
        逐行映射（签什么 URL、出哪些字段）留在各自的公开方法里。"""
        stmt = (
            select(*columns)
            .join(Generation, Generation.id == Asset.generation_id)
            .where(
                Asset.owner_user_id == owner_id,
                Asset.deleted_at.is_(None),
                Asset.source == "generated",
                Asset.kind == asset_kind,
                *extra_where,
                Generation.deleted_at.is_(None),
            )
            .order_by(Asset.created_at.desc(), Asset.id.desc())
            .limit(limit + 1)
        )
        if cursor is not None:
            stmt = stmt.where(
                tuple_(Asset.created_at, Asset.id) < (cursor.created_at, cursor.asset_id)
            )

        rows = (await self._session.execute(stmt)).all()
        has_next = len(rows) > limit
        rows = rows[:limit]

        next_cursor: ReferenceCursor | None = None
        if has_next and rows:
            last = rows[-1]
            next_cursor = ReferenceCursor(created_at=last.created_at, asset_id=last.id)
        return rows, next_cursor

    async def list_reference_image_candidates(
        self,
        *,
        owner_id: uuid.UUID,
        limit: int,
        cursor: ReferenceCursor | None = None,
    ) -> tuple[list[AssetReferenceCandidateOut], ReferenceCursor | None]:
        """图片/视频生成表单里的「从作品中选」候选图。

        只返回当前用户 text_to_image generation 的未删除 generated image asset。
        这里一次性签好缩略图 URL，避免前端打开 picker 后对每个 asset 再打一次
        `/download-url`，也避免缩略格加载原图。
        """
        rows, next_cursor = await self._list_generated_candidate_rows(
            owner_id=owner_id,
            limit=limit,
            cursor=cursor,
            asset_kind="image",
            columns=(
                Asset.id,
                Asset.storage_key,
                Asset.thumbnail_storage_key,
                Asset.mime_type,
                Asset.size_bytes,
                Asset.width,
                Asset.height,
                Asset.created_at,
            ),
            extra_where=(Generation.kind == "text_to_image",),
        )

        items: list[AssetReferenceCandidateOut] = []
        for r in rows:
            # Phase C: 有 thumbnail 走稳定 proxy URL(immutable 1 年),否则降级
            # 到 storage_key presigned。picker 是高频 UI(image-to-video form
            # 切换 reference 时反复打开),稳定 URL 让浏览器跨次打开秒级渲染。
            if r.thumbnail_storage_key:
                preview_url = f"/api/v1/assets/{r.id}/thumb"
            else:
                preview_url = await self._storage.create_presigned_download_url(
                    r.storage_key, expires_in=DEFAULT_URL_TTL_SECONDS
                )
            items.append(
                AssetReferenceCandidateOut(
                    asset_id=r.id,
                    preview_url=preview_url,
                    mime_type=r.mime_type,
                    size_bytes=r.size_bytes,
                    width=r.width,
                    height=r.height,
                    created_at=r.created_at,
                )
            )

        return items, next_cursor

    async def list_generated_audio_candidates(
        self,
        *,
        owner_id: uuid.UUID,
        limit: int,
        cursor: ReferenceCursor | None = None,
    ) -> tuple[list[AssetAudioCandidateOut], ReferenceCursor | None]:
        """数字人音频输入「从语音作品选择」候选。

        只返回当前用户未删除的 generated audio asset；用户手动上传的参考音频
        不混入，避免“已生成作品”选择器语义漂移。
        """
        rows, next_cursor = await self._list_generated_candidate_rows(
            owner_id=owner_id,
            limit=limit,
            cursor=cursor,
            asset_kind="audio",
            columns=(
                Asset.id,
                Asset.storage_key,
                Asset.mime_type,
                Asset.size_bytes,
                Asset.duration_seconds,
                Asset.created_at,
                Generation.prompt,
                Generation.model_id,
            ),
        )

        items: list[AssetAudioCandidateOut] = []
        for r in rows:
            download_url = await self._storage.create_presigned_download_url(
                r.storage_key, expires_in=DEFAULT_URL_TTL_SECONDS
            )
            items.append(
                AssetAudioCandidateOut(
                    asset_id=r.id,
                    download_url=download_url,
                    mime_type=r.mime_type,
                    size_bytes=r.size_bytes,
                    duration_seconds=(
                        float(r.duration_seconds) if r.duration_seconds is not None else None
                    ),
                    prompt=r.prompt,
                    model_id=r.model_id,
                    created_at=r.created_at,
                )
            )

        return items, next_cursor

    async def list_generated_video_candidates(
        self,
        *,
        owner_id: uuid.UUID,
        limit: int,
        cursor: ReferenceCursor | None = None,
    ) -> tuple[list[AssetVideoCandidateOut], ReferenceCursor | None]:
        """视频编辑「从作品中选」视频输入候选。

        只返回当前用户未删除的 generated video asset；用户手动上传的参考视频
        不混入，避免“已生成作品”选择器语义漂移。
        """
        rows, next_cursor = await self._list_generated_candidate_rows(
            owner_id=owner_id,
            limit=limit,
            cursor=cursor,
            asset_kind="video",
            columns=(
                Asset.id,
                Asset.storage_key,
                Asset.thumbnail_storage_key,
                Asset.mime_type,
                Asset.size_bytes,
                Asset.duration_seconds,
                Asset.created_at,
                Generation.prompt,
                Generation.model_id,
            ),
        )

        items: list[AssetVideoCandidateOut] = []
        for r in rows:
            download_url = await self._storage.create_presigned_download_url(
                r.storage_key, expires_in=DEFAULT_URL_TTL_SECONDS
            )
            thumbnail_url = (
                await self._storage.create_presigned_download_url(
                    r.thumbnail_storage_key, expires_in=DEFAULT_URL_TTL_SECONDS
                )
                if r.thumbnail_storage_key
                else None
            )
            items.append(
                AssetVideoCandidateOut(
                    asset_id=r.id,
                    download_url=download_url,
                    thumbnail_url=thumbnail_url,
                    mime_type=r.mime_type,
                    size_bytes=r.size_bytes,
                    duration_seconds=(
                        float(r.duration_seconds) if r.duration_seconds is not None else None
                    ),
                    prompt=r.prompt,
                    model_id=r.model_id,
                    created_at=r.created_at,
                )
            )

        return items, next_cursor

    async def delete_asset(self, *, owner_id: uuid.UUID, asset_id: uuid.UUID) -> bool:
        """软删单个 asset（按粒度删除一张图 / 一段视频）。

        Returns True if newly deleted, False if it was already soft-deleted (idempotent).
        Raises LookupError if the row does not exist OR is owned by someone else
        (intentional: same as generation delete — do not distinguish wrong-owner from missing).

        条件 UPDATE（`WHERE deleted_at IS NULL`）而非 read-then-write：并发双删
        只有一边拿到 rowcount=1，路由层不会双 enqueue cleanup / 双发 SSE。

        Side effects (cleanup job enqueue, user-channel event publish) are the route
        layer's responsibility — kept here as a single-row mutation for testability.
        """
        result = cast(
            CursorResult[tuple[()]],
            await self._session.execute(
                _upd(Asset)
                .where(
                    Asset.id == asset_id,
                    Asset.owner_user_id == owner_id,
                    Asset.deleted_at.is_(None),
                )
                .values(deleted_at=datetime.now(UTC))
            ),
        )
        if result.rowcount > 0:
            await self._session.commit()
            return True
        # rowcount=0：区分「已软删（幂等 False）」vs「不存在 / 他人（404）」
        exists = await self._session.scalar(
            select(Asset.id).where(Asset.id == asset_id, Asset.owner_user_id == owner_id)
        )
        if exists is None:
            raise LookupError(f"asset {asset_id} not found")
        return False

    async def batch_delete_assets(
        self, *, owner_id: uuid.UUID, asset_ids: list[uuid.UUID]
    ) -> BatchDeleteResult:
        """批量软删 owner 自己的 assets。单事务,partial success(他人/不存在 mix 进 not_found)。

        副作用(cleanup job enqueue、SSE publish)由路由层基于返回的 `deleted` 列表
        驱动 —— 与 single-delete 路径保持一致(见 app/api/v1/assets.py:delete_asset)。

        调用方约束:
        - len(asset_ids) <= 100(超限路由层应返 400,这里不重复校验)
        - 允许空列表 → 返回三个空数组(便于前端在拖到没东西可删时仍然安全调用)
        """
        if not asset_ids:
            return BatchDeleteResult(deleted=[], already_deleted=[], not_found=[])

        unique_ids = list(dict.fromkeys(asset_ids))  # dedup,保留首次顺序

        # 条件 UPDATE ... RETURNING 判定 newly deleted(语义同 delete_asset):
        # 并发删除撞行时该行条件不成立,不双计 → 路由层不双 enqueue/双发 SSE。
        updated = (
            (
                await self._session.execute(
                    _upd(Asset)
                    .where(
                        Asset.id.in_(unique_ids),
                        Asset.owner_user_id == owner_id,
                        Asset.deleted_at.is_(None),
                    )
                    .values(deleted_at=datetime.now(UTC))
                    .returning(Asset.id)
                )
            )
            .scalars()
            .all()
        )
        deleted_set = set(updated)

        # 其余 id 按「owner 名下是否存在」拆 already_deleted / not_found,
        # 三桶并集 == dedup 后输入(路由层契约 deleted+not_found==input 不变)。
        remaining = [aid for aid in unique_ids if aid not in deleted_set]
        owned_remaining: set[uuid.UUID] = set()
        if remaining:
            owned_rows = await self._session.execute(
                select(Asset.id).where(
                    Asset.id.in_(remaining),
                    Asset.owner_user_id == owner_id,
                )
            )
            owned_remaining = set(owned_rows.scalars().all())

        deleted = [aid for aid in unique_ids if aid in deleted_set]
        already_deleted = [aid for aid in unique_ids if aid in owned_remaining]
        not_found = [
            aid for aid in unique_ids if aid not in deleted_set and aid not in owned_remaining
        ]

        if deleted:
            await self._session.commit()

        return BatchDeleteResult(
            deleted=deleted, already_deleted=already_deleted, not_found=not_found
        )

    async def filter_alive_asset_ids(self, *, asset_ids: Iterable[uuid.UUID | str]) -> set[str]:
        """从给定 asset_id 集中筛出**未**被软删的那一部分（字符串形式）。

        路由层在 list_generations 时调用：用它把 generation.output_asset_ids
        中已软删的剔掉再返给前端，DB 上的 generation 记录本身不动。
        """
        normalized = [uuid.UUID(a) if isinstance(a, str) else a for a in asset_ids]
        if not normalized:
            return set()
        result = await self._session.execute(
            select(Asset.id).where(
                Asset.id.in_(normalized),
                Asset.deleted_at.is_(None),
            )
        )
        return {str(r) for r in result.scalars().all()}
