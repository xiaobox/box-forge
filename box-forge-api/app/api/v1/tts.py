"""TTS 预览路由。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_current_user, get_db_session, get_object_storage, get_settings_dep
from app.infra.object_storage import ObjectStorage
from app.models import User
from app.schemas.tts import TtsPreviewOut, TtsPreviewRequest, TtsVoicePreviewIn, TtsVoicePreviewOut
from app.services.tts_preview_service import (
    TtsPreviewFailed,
    TtsPreviewRateLimited,
    TtsPreviewService,
    TtsPreviewUnavailable,
)
from app.services.tts_voice_sample_service import TtsVoicePreviewFailed, TtsVoiceSampleService
from app.settings import Settings

router = APIRouter(prefix="/tts", tags=["tts"])


@router.post("/preview", response_model=TtsPreviewOut)
async def preview_tts(
    payload: TtsPreviewRequest,
    user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
) -> TtsPreviewOut:
    service = TtsPreviewService(settings=settings, storage=storage)
    try:
        return await service.create_preview(user_id=user.id, req=payload)
    except TtsPreviewUnavailable as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except TtsPreviewRateLimited as exc:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
            headers={"Retry-After": "3"},
        ) from exc
    except TtsPreviewFailed as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc


@router.post("/voice-preview", response_model=TtsVoicePreviewOut)
async def tts_voice_preview(
    payload: TtsVoicePreviewIn,
    user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings_dep),
    storage: ObjectStorage = Depends(get_object_storage),
    session: AsyncSession = Depends(get_db_session),
) -> TtsVoicePreviewOut:
    service = TtsVoiceSampleService(session=session, settings=settings, storage=storage)
    try:
        audio_url = await service.get_or_create(
            user=user, model_id=payload.model_id, voice_id=payload.voice_id
        )
    except PermissionError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except TtsVoicePreviewFailed as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    return TtsVoicePreviewOut(audio_url=audio_url)
