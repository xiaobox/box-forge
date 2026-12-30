"""平台级元信息。"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.deps import get_settings_dep
from app.schemas.meta import AppVersionOut
from app.settings import Settings
from app.versioning import get_refreshable_client_version

router = APIRouter(prefix="/meta", tags=["meta"])


@router.get("/version", response_model=AppVersionOut)
async def get_app_version(settings: Settings = Depends(get_settings_dep)) -> AppVersionOut:
    return AppVersionOut(version=get_refreshable_client_version(settings))
