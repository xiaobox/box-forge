"""generations 路由。"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime
from typing import Literal, cast

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import (
    get_db_session,
    get_object_storage,
    get_settings_dep,
    require_scope,
)
from app.infra.object_storage import ObjectStorage
from app.models import User
from app.models.generation import Generation
from app.providers.base import GenerationKind
from app.providers.registry import ProviderRegistry
from app.schemas.generation import (
    GenerationCreate,
    GenerationOut,
    GenerationStatus,
    ProjectFacetOut,
)
from app.services.asset_service import AssetService
from app.services.generation_service import (
    JOB_ENQUEUE_FAILED_CODE,
    JOB_ENQUEUE_FAILED_MESSAGE,
    GenerationService,
    InFlightLimitExceeded,
    assemble_generation_outs,
)
from app.services.reference_image_metadata import ImageMetadataError
from app.services.reference_video_metadata import VideoMetadataError
from app.settings import Settings
from app.versioning import get_refreshable_client_version

log = logging.getLogger(__name__)

router = APIRouter(prefix="/generations", tags=["generations"])

#: error_code 值在此集合时,_temporary_output_urls 需要 provider_response 才能抽出
#: 上游短命 URL;GET /{generation_id} 默认 defer 该列(可达 MB 级 JSONB),仅这些
#: 罕见分支二次加载。单一来源,别再散落内联 {"all_assets_persist_failed", ...}。
_PERSIST_FAILED_ERROR_CODES = frozenset({"all_assets_persist_failed", "some_assets_persist_failed"})


def _get_registry(request: Request) -> ProviderRegistry:
    return cast(ProviderRegistry, request.app.state.provider_registry)


@router.post("", response_model=GenerationOut)
async def create_generation(
    payload: GenerationCreate,
    request: Request,
    user: User = Depends(require_scope("generation:create")),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
    client_version: str | None = Header(default=None, alias="X-Box-Client-Version"),
) -> GenerationOut:
    _reject_stale_browser_client(request, settings, client_version)
    registry = _get_registry(request)
    service = GenerationService(
        session=session,
        settings=settings,
        registry=registry,
        storage=request.app.state.storage,
        probe_reference_video=True,
        probe_reference_image=True,
    )
    try:
        gen = await service.create_generation(
            owner_id=user.id,
            kind=payload.kind,
            model_id=payload.model_id,
            prompt=payload.prompt,
            params=payload.params,
            input_asset_ids=payload.input_asset_ids,
            project_id=payload.project_id,
            creator_primary_team_id=user.primary_team_id,
            creator_secondary_team_id=user.secondary_team_id,
            actor_role=user.role,
        )
    except InFlightLimitExceeded as exc:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=f"工坊满负荷：已有 {exc.limit} 个任务在锻造，等一炉出来再开。",
        ) from exc
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except (VideoMetadataError, ImageMetadataError) as exc:
        raise HTTPException(exc.status_code, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    arq_pool = request.app.state.arq_pool
    try:
        await arq_pool.enqueue_job("run_generation", str(gen.id))
    except Exception as exc:
        gen.status = "failed"
        gen.completed_at = datetime.now(UTC)
        gen.error_code = JOB_ENQUEUE_FAILED_CODE
        gen.error_message = JOB_ENQUEUE_FAILED_MESSAGE
        await session.commit()
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="failed to enqueue generation job"
        ) from exc

    return GenerationOut.model_validate(gen)


def _reject_stale_browser_client(
    request: Request,
    settings: Settings,
    client_version: str | None,
) -> None:
    """Block stale browser submits once clients know how to report their build id.

    Missing client_version is allowed for compatibility with already-open tabs from
    before this mechanism shipped, and for PAT/API clients.
    """
    current = get_refreshable_client_version(settings).strip()
    if not current or current == "dev" or not client_version:
        return
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer bf_"):
        return
    if client_version.strip() != current:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="当前页面版本较旧，请刷新后再提交",
        )


@router.get("/project-facets", response_model=list[ProjectFacetOut])
async def list_project_facets(
    request: Request,
    user: User = Depends(require_scope("generation:read")),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> list[ProjectFacetOut]:
    """当前用户「有作品的项目」选项（Library 项目筛选用）。

    必须声明在 GET /{generation_id} 之前，否则被动态段当 UUID 捕获。
    """
    registry = _get_registry(request)
    service = GenerationService(session=session, settings=settings, registry=registry)
    return await service.list_project_facets(owner_id=user.id)


@router.get("/{generation_id}", response_model=GenerationOut)
async def get_generation(
    generation_id: uuid.UUID,
    request: Request,
    user: User = Depends(require_scope("generation:read")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
) -> GenerationOut:
    registry = _get_registry(request)
    service = GenerationService(session=session, settings=settings, registry=registry)
    # 跨用户开放(spec 2026-05-09 + Discover「做同款」2026-05-28):已登录均可读未软删 generation。
    # `user` 依赖仍保留以强制认证;SSE 进度流走 owner-only 路径(sse.py)不受影响。
    _ = user
    gen = await service.get_generation_for_view(
        generation_id=generation_id,
        include_provider_response=False,
    )
    if gen is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    if gen.error_code in _PERSIST_FAILED_ERROR_CODES:
        # 罕见分支:persist 失败时 _temporary_output_urls 需要 provider_response,
        # 二次加载(带上该列)。绝大多数请求走上面的 defer 路径,省掉 MB 级 JSONB。
        gen = await service.get_generation_for_view(
            generation_id=generation_id,
            include_provider_response=True,
        )
        assert gen is not None

    asset_service = AssetService(session=session, settings=settings, storage=storage)
    out = GenerationOut.model_validate(gen)
    out.output_asset_ids = await _filter_alive_outputs(asset_service, out.output_asset_ids)
    out.temporary_output_urls = _temporary_output_urls(gen)
    return out


class ProjectCorrectionIn(BaseModel):
    project_id: uuid.UUID


@router.patch("/{generation_id}/project", response_model=GenerationOut)
async def correct_generation_project(
    generation_id: uuid.UUID,
    payload: ProjectCorrectionIn,
    request: Request,
    user: User = Depends(require_scope("generation:create")),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_settings_dep),
) -> GenerationOut:
    registry = _get_registry(request)
    service = GenerationService(session=session, settings=settings, registry=registry)
    try:
        gen = await service.correct_project(
            generation_id=generation_id, actor=user, project_id=payload.project_id
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="generation not found") from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return GenerationOut.model_validate(gen)


@router.get("", response_model=list[GenerationOut])
async def list_generations(
    request: Request,
    user: User = Depends(require_scope("generation:read")),
    session: AsyncSession = Depends(get_db_session),
    storage: ObjectStorage = Depends(get_object_storage),
    settings: Settings = Depends(get_settings_dep),
    limit: int = Query(20, ge=1, le=200),
    before: datetime | None = Query(None, description="keyset cursor: created_at < before"),
    before_id: uuid.UUID | None = Query(
        None,
        description="id tiebreaker：与 before 联用按 (created_at, id) 二元 keyset，"
        "等值 created_at 跨页不丢行；缺省保持单键行为",
    ),
    since: datetime | None = Query(None, description="date 下界: created_at >= since"),
    kind: list[GenerationKind] | None = Query(None, description="可重复传，多值 OR"),
    status: list[GenerationStatus] | None = Query(None, description="可重复传，多值 OR"),
    project_id: list[uuid.UUID] | None = Query(
        None, description="可重复传，多值 OR；按 Generation.project_id 过滤"
    ),
    has_outputs: bool = Query(
        False,
        description="true 时仅返还有存活产物的 generation（Library asset 视图用，"
        "零产物行不占分页页面）",
    ),
    feed_visible: bool = Query(
        False,
        description="true 时按生成页作品流口径：在途 / 失败 / 还有存活产物的 generation"
        "（产物全删的 succeeded 行不返）",
    ),
    origin: Literal["canvas"] | None = Query(None, description="canvas 时只返回画布里生成的作品"),
) -> list[GenerationOut]:
    registry = _get_registry(request)
    service = GenerationService(session=session, settings=settings, registry=registry)
    rows = await service.list_generations(
        owner_id=user.id,
        limit=limit,
        before=before,
        before_id=before_id,
        since=since,
        kinds=kind,
        statuses=status,
        project_ids=project_id,
        has_outputs=has_outputs,
        feed_visible=feed_visible,
        origin=origin,
    )
    asset_service = AssetService(session=session, settings=settings, storage=storage)
    return await assemble_generation_outs(asset_service, rows, viewer=user)


async def _filter_alive_outputs(
    asset_service: AssetService, ids: list[uuid.UUID]
) -> list[uuid.UUID]:
    if not ids:
        return []
    alive = await asset_service.filter_alive_asset_ids(asset_ids=list(ids))
    return [a for a in ids if str(a) in alive]


def _temporary_output_urls(gen: Generation) -> list[str]:
    """Expose short-lived provider URLs only when our persistence step failed.

    This keeps the normal API surface storage-backed, while letting the UI show
    a Vidu video that was generated upstream but could not be copied from the
    provider's object store into our US3 bucket.
    """
    if gen.error_code not in _PERSIST_FAILED_ERROR_CODES:
        return []
    raw = gen.provider_response
    if not isinstance(raw, dict):
        return []
    output = raw.get("output")
    if not isinstance(output, dict):
        return []
    urls = output.get("urls")
    if not isinstance(urls, list):
        return []
    return [u for u in urls if isinstance(u, str) and u.startswith("https://")]
