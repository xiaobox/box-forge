"""KlingAvatarProvider —— 直连可灵数字人。

generate() 两模式（upload / tts），异步返回 ProviderTask（avatar task_id），
接入现有 poll_generation 主轮询。fetch_status() 查 avatar 任务并映射状态。
TTS 同步调用，submit_tts 一次 POST 返回音频 URL。
"""

from __future__ import annotations

from typing import Any, ClassVar

from app.providers.base import (
    BaseProvider,
    GenerationKind,
    GenerationRequest,
    ProviderResult,
    ProviderResultAsset,
    ProviderStatus,
    ProviderTask,
)
from app.providers.exceptions import INTERNAL, ProviderError
from app.providers.kling.client import KlingClient
from app.providers.kling.errors import kling_task_failure_error_code
from app.providers.kling.models import KlingAvatarModel


def _first_asset_for_mime(req: GenerationRequest, prefix: str) -> Any:
    for a in req.input_assets:
        if a.asset_id and a.mime_type.startswith(prefix) and a.presigned_url:
            return a
    return None


class KlingAvatarProvider(BaseProvider):
    name: ClassVar[str] = "kling_avatar"
    supports: ClassVar[set[GenerationKind]] = {"digital_human"}
    is_async: ClassVar[bool] = True

    def __init__(
        self,
        *,
        access_key: str,
        secret_key: str,
        base_url: str,
        model: KlingAvatarModel,
        proxy: str = "",
        timeout: float = 60.0,
    ) -> None:
        self._model = model
        self._client = KlingClient(
            access_key=access_key,
            secret_key=secret_key,
            base_url=base_url,
            proxy=proxy,
            timeout=timeout,
        )

    async def generate(self, request: GenerationRequest) -> ProviderTask:
        p = request.params
        img = _first_asset_for_mime(request, "image/")
        if img is None:
            raise ProviderError("invalid_request", "digital_human requires a reference image asset")

        audio_source = str(p.get("audio_source") or "")
        if audio_source == "tts":
            # 锁定复用：worker 已把试听 token 解析成 US3 直链，直接当 sound_file，
            # 优先复用试听音频，避免重新合成后声音变化。
            reused = str(p.get("tts_audio_url") or "")
            sound_file = reused if reused else await self._run_tts(request)
        elif audio_source == "upload":
            audio = _first_asset_for_mime(request, "audio/")
            if audio is None:
                raise ProviderError(
                    "invalid_request", "digital_human upload mode requires an audio asset"
                )
            # 音频走 US3 直链让可灵北京自拉，避开 worker 跨境上传（同 image）
            sound_file = audio.presigned_url
        else:
            raise ProviderError(
                "invalid_request", "digital_human requires audio_source = upload | tts"
            )

        body: dict[str, Any] = {
            # image 传 US3 for_upstream 直链（doc 支持 URL），可灵北京自拉，
            # 避开 worker 几 MB base64 经 1Mbps 香港 EIP 上传 WriteTimeout。
            "image": img.presigned_url,
            "sound_file": sound_file,
            "mode": self._model.mode,
            "watermark_info": {"enabled": False},
        }
        prompt = request.prompt.strip()
        if prompt:
            body["prompt"] = prompt
        if request.generation_id:
            body["external_task_id"] = request.generation_id

        task_id = await self._client.submit_avatar(body)
        return ProviderTask(external_id=task_id, raw_response={"avatar_task_id": task_id})

    async def _run_tts(self, request: GenerationRequest) -> str:
        """文字转语音 → 返回音频 URL（当 avatar 的 sound_file）。

        TTS 同步返回 audios[0].url，无需轮询。
        client.submit_tts 已封装从 POST 响应取 url。
        """
        p = request.params
        return await self._client.submit_tts(
            {
                "text": str(p.get("tts_text") or ""),
                "voice_id": str(p.get("voice_id") or ""),
                "voice_language": str(p.get("voice_language") or "zh"),
                "voice_speed": round(float(p.get("voice_speed") or 1.0), 1),
            }
        )

    async def fetch_status(self, external_id: str) -> ProviderStatus:
        data = await self._client.fetch_avatar(external_id)
        status = str(data.get("task_status", "")).lower()
        if status in ("submitted", "processing"):
            return ProviderStatus(
                state="running", progress=None, result=None, error_code=None, error_message=None
            )
        if status == "succeed":
            videos = (data.get("task_result") or {}).get("videos") or []
            if not videos:
                return ProviderStatus(
                    state="failed",
                    progress=None,
                    result=None,
                    error_code=INTERNAL,
                    error_message="succeed without videos",
                )
            v = videos[0]
            duration = _parse_duration(v.get("duration"))
            asset = ProviderResultAsset(
                bytes_or_url=str(v.get("url")),
                mime_type="video/mp4",
                width=None,
                height=None,
                duration_seconds=duration,
            )
            return ProviderStatus(
                state="succeeded",
                progress=1.0,
                result=ProviderResult(assets=[asset], raw_response=data),
                error_code=None,
                error_message=None,
            )
        if status == "failed":
            msg = str(data.get("task_status_msg") or "task failed")
            return ProviderStatus(
                state="failed",
                progress=None,
                result=None,
                error_code=kling_task_failure_error_code(msg),
                error_message=msg,
            )
        return ProviderStatus(
            state="failed",
            progress=None,
            result=None,
            error_code=INTERNAL,
            error_message=f"unknown task_status: {status}",
        )

    async def cancel(self, external_id: str) -> None:
        raise NotImplementedError("Kling does not expose a task cancel endpoint")


def _parse_duration(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None
