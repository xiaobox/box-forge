"""音色试听样本：固定短句合成一次 + 全局缓存复用（设计契约 §4）。

与 `tts_preview_service.py`（数字人试听，用户自由输入文本 + 可灵直连）不同——本服务面向
语音生成模块选模型/选音色时的「听一下这个音色」场景：固定短句（`SAMPLE_TEXTS`）+
UCloud 网关 TTS provider，按 (model, voice) 缓存到 US3，全用户共享、永不重复合成。
"""

from __future__ import annotations

import re

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.infra.http_download import download_url_to_bytes
from app.infra.object_storage import ObjectStorage
from app.models import User
from app.providers.base import GenerationRequest
from app.providers.exceptions import ProviderError
from app.providers.ucloud import derive_capability, get_by_logical_id, list_enabled
from app.providers.ucloud.voices import SAMPLE_TEXTS
from app.providers.ucloud_speech import UCloudSpeechProvider
from app.services.generation_service import _POLICY_BYPASS_ROLES, MODEL_NOT_AVAILABLE_FOR_TEAM
from app.services.team_model_policy_service import TeamModelPolicyService, is_model_available
from app.settings import Settings

VOICE_SAMPLE_PREFIX = "tts-voice-samples"
_SLUG_RE = re.compile(r"[^a-z0-9._-]+")
_EXT_BY_STYLE = {"speech_json": "wav", "t2a_v2": "mp3", "speech_binary": "wav"}


class TtsVoicePreviewFailed(RuntimeError):  # noqa: N818
    """上游合成/下载失败（网络抖动、上游错误等），语义同 TtsPreviewFailed。"""


def _slug(s: str) -> str:
    return _SLUG_RE.sub("-", s.lower()).strip("-")


class TtsVoiceSampleService:
    def __init__(self, session: AsyncSession, settings: Settings, storage: ObjectStorage) -> None:
        self._session = session
        self._settings = settings
        self._storage = storage

    async def get_or_create(self, *, user: User, model_id: str, voice_id: str) -> str:
        entry = get_by_logical_id(model_id)
        if entry is None or entry.kind != "text_to_speech" or entry.tts_config is None:
            raise ValueError(f"model_id {model_id} 不是有效的语音模型")
        # 此入口直接构造 provider，不经过只注册 enabled 模型的 factory。
        # 缓存查询和团队/admin 权限旁路前先拦截，避免旧页面继续调用已下架型号。
        if model_id not in {model.logical_id for model in list_enabled()}:
            raise ValueError(f"model_id {model_id} 已下架，请选择其他语音模型")
        if not self._settings.ucloud_enabled:
            raise ValueError("当前未启用该语音模型")
        cfg = entry.tts_config

        await self._enforce_model_policy(user=user, model_id=model_id)

        voice = next((v for v in cfg.voices if v.voice_id == voice_id), None)
        if voice is None:
            raise ValueError(f"voice_id {voice_id} 不存在")

        ext = _EXT_BY_STYLE.get(cfg.endpoint_style, "wav")
        key = f"{VOICE_SAMPLE_PREFIX}/{_slug(model_id)}/{_slug(voice_id)}.{ext}"

        if await self._storage.head_object(key):
            return await self._storage.create_presigned_download_url(key)

        provider = UCloudSpeechProvider(
            entry=entry,
            api_key=self._settings.ucloud_api_key.get_secret_value(),
            base_url=self._settings.ucloud_base_url,
            proxy=self._settings.ucloud_proxy,
        )
        req = GenerationRequest(
            generation_id=f"voice-sample:{key}",
            kind="text_to_speech",
            model_id=model_id,
            prompt=SAMPLE_TEXTS[voice.sample_text_lang],
            params={"voice": voice_id},
        )
        try:
            result = await provider.generate(req)
            asset = result.assets[0]
            data = asset.bytes_or_url
            if isinstance(data, str):
                data = await download_url_to_bytes(data)
            await self._storage.put_object_bytes(key, data, asset.mime_type)
            audio_url = await self._storage.create_presigned_download_url(key)
        except (ProviderError, httpx.HTTPError, ValueError) as exc:
            # 兜底范式对齐 tts_preview_service.create_preview：上游抖动不穿透成裸 500
            raise TtsVoicePreviewFailed("试听失败，请稍后重试") from exc
        return audio_url

    async def _enforce_model_policy(self, *, user: User, model_id: str) -> None:
        """口径对齐 `generation_service._enforce_model_policy`（admin 旁路 / mock 跳过 /
        无二级团队拒 / 按团队策略 `is_model_available` 判定）。"""
        if user.role in _POLICY_BYPASS_ROLES:
            return
        if model_id.startswith("mock/"):
            return
        if user.secondary_team_id is None:
            raise PermissionError(MODEL_NOT_AVAILABLE_FOR_TEAM)
        policy = await TeamModelPolicyService(self._session).get_policy(user.secondary_team_id)
        if not is_model_available(
            derive_capability("text_to_speech"),
            model_id,
            default_new_models=policy.default_new_models,
            disabled_model_ids=policy.disabled_model_ids,
        ):
            raise PermissionError(MODEL_NOT_AVAILABLE_FOR_TEAM)
