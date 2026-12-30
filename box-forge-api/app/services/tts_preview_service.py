"""TTS 预览：合成 → 落 US3 → 返回可播放 URL + token（供生成时锁定复用）。"""

from __future__ import annotations

import uuid

import httpx

from app.infra.http_download import download_url_to_bytes
from app.infra.object_storage import ObjectStorage
from app.providers.exceptions import RATE_LIMITED, ProviderError
from app.providers.kling.client import build_kling_client
from app.schemas.tts import TtsPreviewOut, TtsPreviewRequest
from app.services.tts_validation import validate_tts_params
from app.settings import Settings

TTS_PREVIEW_PREFIX = "tts-previews"
_CONTENT_TYPE = "audio/mpeg"


class TtsPreviewUnavailable(RuntimeError):  # noqa: N818
    """可灵未配置/不可用，无法试听。"""


class TtsPreviewFailed(RuntimeError):  # noqa: N818
    """上游合成/下载失败（网络抖动、上游错误等）。"""


class TtsPreviewRateLimited(TtsPreviewFailed):
    """上游明确返回限流。"""


class TtsPreviewService:
    def __init__(self, settings: Settings, storage: ObjectStorage) -> None:
        self._settings = settings
        self._storage = storage

    async def create_preview(self, *, user_id: uuid.UUID, req: TtsPreviewRequest) -> TtsPreviewOut:
        norm = validate_tts_params(req.text, req.voice_id, req.voice_language, req.voice_speed)
        client = build_kling_client(self._settings)
        if client is None:
            raise TtsPreviewUnavailable("数字人语音服务当前不可用")
        try:
            url = await client.submit_tts(
                {
                    "text": norm.text,
                    "voice_id": norm.voice_id,
                    "voice_language": norm.voice_language,
                    "voice_speed": norm.voice_speed,
                }
            )
            data = await download_url_to_bytes(url)
            key = f"{TTS_PREVIEW_PREFIX}/{user_id}/{uuid.uuid4().hex}.mp3"
            await self._storage.put_object_bytes(key, data, _CONTENT_TYPE)
            audio_url = await self._storage.create_presigned_download_url(key)
        except ProviderError as exc:
            if exc.error_code == RATE_LIMITED:
                raise TtsPreviewRateLimited("试听请求太频繁，请稍后重试") from exc
            raise TtsPreviewFailed("试听失败，请稍后重试") from exc
        except (httpx.HTTPError, ValueError) as exc:
            raise TtsPreviewFailed("试听失败，请稍后重试") from exc
        return TtsPreviewOut(audio_url=audio_url, token=key, content_type=_CONTENT_TYPE)
