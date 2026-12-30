"""可灵 Kling 官方 API HTTP client（直连 api-beijing.klingai.com，JWT HS256）。

封装：submit_avatar / fetch_avatar / submit_tts（同步，直接返回音频 URL）。
每次请求现签 JWT（不缓存，避开 1004 已失效）。错误经 raise_for_kling_status 归一。
"""

from __future__ import annotations

import time
from typing import Any

import httpx
import jwt

from app.providers.exceptions import (
    INTERNAL,
    UPSTREAM_NETWORK_EXCEPTIONS,
    ProviderError,
    upstream_network_error,
)
from app.providers.kling.errors import kling_task_failure_error_code, raise_for_kling_status
from app.settings import Settings

_JWT_TTL_SECONDS = 1800  # 30min（doc 示例）
_AVATAR_PATH = "/v1/videos/avatar/image2video"
_TTS_PATH = "/v1/audio/tts"


class KlingClient:
    def __init__(
        self,
        access_key: str,
        secret_key: str,
        base_url: str,
        *,
        proxy: str = "",
        timeout: float = 60.0,
    ) -> None:
        self._ak = access_key
        self._sk = secret_key
        self._base_url = base_url.rstrip("/")
        self._proxy = proxy or None
        self._timeout = timeout

    def _auth_header(self) -> dict[str, str]:
        now = int(time.time())
        token = jwt.encode(
            {"iss": self._ak, "exp": now + _JWT_TTL_SECONDS, "nbf": now - 5},
            self._sk,
            headers={"alg": "HS256", "typ": "JWT"},
        )
        return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

    def _client_kwargs(self) -> dict[str, Any]:
        # Kling has its own proxy knob. Ignore ambient HTTP(S)_PROXY here because
        # local Docker dev often carries a stale generic proxy for Feishu/oauth.
        kw: dict[str, Any] = {"timeout": self._timeout, "trust_env": False}
        if self._proxy:
            kw["proxy"] = self._proxy
        return kw

    async def _post(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        url = f"{self._base_url}{path}"
        try:
            async with httpx.AsyncClient(**self._client_kwargs()) as http:
                resp = await http.post(url, headers=self._auth_header(), json=body)
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc
        raise_for_kling_status(resp)
        data = resp.json().get("data")
        if not isinstance(data, dict):
            raise ProviderError(INTERNAL, "kling response missing data", raw=resp.json())
        return data

    async def _get(self, path: str) -> dict[str, Any]:
        url = f"{self._base_url}{path}"
        try:
            async with httpx.AsyncClient(**self._client_kwargs()) as http:
                resp = await http.get(url, headers=self._auth_header())
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc
        raise_for_kling_status(resp)
        data = resp.json().get("data")
        if not isinstance(data, dict):
            raise ProviderError(INTERNAL, "kling response missing data", raw=resp.json())
        return data

    async def submit_avatar(self, body: dict[str, Any]) -> str:
        data = await self._post(_AVATAR_PATH, body)
        task_id = data.get("task_id")
        if not task_id:
            raise ProviderError(INTERNAL, "kling avatar submit missing task_id", raw=data)
        return str(task_id)

    async def fetch_avatar(self, task_id: str) -> dict[str, Any]:
        return await self._get(f"{_AVATAR_PATH}/{task_id}")

    async def submit_tts(self, body: dict[str, Any]) -> str:
        """同步从 audios[0].url 获取合成音频，供数字人请求的 sound_file 使用。"""
        data = await self._post(_TTS_PATH, body)
        status = str(data.get("task_status") or "").lower()
        if status == "failed":
            msg = str(data.get("task_status_msg") or "kling tts task failed")
            raise ProviderError(kling_task_failure_error_code(msg), msg, raw=data)
        if status and status != "succeed":
            raise ProviderError(INTERNAL, f"kling tts task did not succeed: {status}", raw=data)
        audios = (data.get("task_result") or {}).get("audios") or []
        url = audios[0].get("url") if audios else None
        if not url:
            raise ProviderError(INTERNAL, "kling tts succeeded without audio url", raw=data)
        return str(url)


def build_kling_client(settings: Settings) -> KlingClient | None:
    """按 settings 构造 KlingClient；未配置凭据（kling_enabled=False）返 None。"""
    if not settings.kling_enabled:
        return None
    return KlingClient(
        access_key=settings.kling_access_key.get_secret_value(),
        secret_key=settings.kling_secret_key.get_secret_value(),
        base_url=settings.kling_base_url,
        proxy=settings.kling_proxy,
    )
