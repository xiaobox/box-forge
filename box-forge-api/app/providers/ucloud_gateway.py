"""经 UCloud AI 网关的 provider 共同基座。

图像 / 视频 / 语音 / gemini 两条 interactions 分支共五个 provider 都打同一个网关：
同一份 api_key、同一个 base_url、同一个出网代理，只是协议体和状态解析各不相同。
原先这五个类各自复制了一份完全一样的 `__init__` 与 `_client_kwargs`。

子类只需覆写 `default_timeout` 并实现自己协议的 generate / fetch_status。
"""

from __future__ import annotations

from dataclasses import replace
from typing import Any, ClassVar

from app.providers.base import BaseProvider, GenerationRequest
from app.providers.exceptions import INVALID_REQUEST, ProviderError
from app.providers.ucloud._common import validate_prompt_contract
from app.providers.ucloud_models import ModelEntry


class UCloudGatewayProvider(BaseProvider):
    """UCloud 网关 provider 基座。

    `default_timeout` 按上游特性由子类覆写，差异都是有意为之（gpt-image 系单次
    合成慢、gemini-omni 上下行可达 ~30MB），不要统一成一个值；构造时显式传
    `timeout` 仍然优先于类默认。
    """

    default_timeout: ClassVar[float] = 120.0

    def __init__(
        self,
        api_key: str,
        base_url: str,
        entry: ModelEntry,
        *,
        proxy: str = "",
        timeout: float | None = None,
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._entry = entry
        # 空串要变成 None：httpx 会把 proxy="" 当作一个真实代理地址去解析。
        self._proxy = proxy or None
        self._timeout = self.default_timeout if timeout is None else timeout

    def _client_kwargs(self, *, timeout: float | None = None) -> dict[str, Any]:
        """httpx.AsyncClient 的构造参数。`timeout` 用于单次请求覆盖（如
        gpt-image-2 按 quality 动态延长）。"""
        kw: dict[str, Any] = {"timeout": timeout if timeout is not None else self._timeout}
        if self._proxy:
            kw["proxy"] = self._proxy
        return kw

    def _validate_prompt_lengths(self, request: GenerationRequest) -> GenerationRequest:
        """Normalize then validate the exact text the provider will submit.

        GenerationService already persists trimmed prompts, but direct provider
        callers and historical worker payloads can bypass it.  Returning a copied
        request keeps the provider body, the service preflight, and frontend
        counters on one contract without mutating the caller's object.
        """
        params = dict(request.params)
        raw_negative = params.get("negative_prompt")
        if isinstance(raw_negative, str):
            negative = raw_negative.strip()
            if negative:
                params["negative_prompt"] = negative
            else:
                params.pop("negative_prompt", None)
        normalized = replace(request, prompt=request.prompt.strip(), params=params)
        try:
            validate_prompt_contract(normalized, self._entry)
        except ValueError as exc:
            raise ProviderError(INVALID_REQUEST, str(exc)) from exc
        return normalized
