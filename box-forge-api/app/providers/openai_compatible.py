"""独立的 OpenAI 兼容网关。目录和执行器只认部署时显式列出的模型。"""

from __future__ import annotations

import asyncio
import base64
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from io import BytesIO
from typing import Any, ClassVar, Literal

import httpx
from PIL import Image

from app.core.model_ids import OPENAI_MODEL_PREFIX
from app.providers.base import (
    BaseProvider,
    GenerationKind,
    GenerationRequest,
    ProviderResult,
    ProviderResultAsset,
    ProviderStatus,
)
from app.providers.chat_completions import SYSTEM_PROMPT, parse_chat_completion
from app.providers.exceptions import (
    INTERNAL,
    INVALID_REQUEST,
    UPSTREAM_UNAVAILABLE,
    ProviderError,
    raise_for_ucloud_status,
)
from app.settings import Settings

_PROMPT_LIMIT = 4000


@dataclass(frozen=True)
class CompatibleModel:
    capability: Literal["text", "image"]
    upstream_id: str

    @property
    def model_id(self) -> str:
        return OPENAI_MODEL_PREFIX[self.capability] + self.upstream_id

    @property
    def kind(self) -> GenerationKind:
        return "text_generation" if self.capability == "text" else "text_to_image"

    def to_model_info(self) -> dict[str, Any]:
        image = self.capability == "image"
        return {
            "model_id": self.model_id,
            "kind": self.kind,
            "provider_name": OpenAICompatibleProvider.name,
            "vendor": "openai_compatible",
            "capability": self.capability,
            "display_name": f"{self.upstream_id} (OpenAI 兼容)",
            "description": "仅支持单张文生图" if image else "仅支持纯文本输入",
            "supported_params": {"n": [1]} if image else {},
            "default_params": {"n": 1} if image else {},
            "max_output_images": 1,
            "image_input_slots": [],
            "video_input_slots": [],
            "supports_negative_prompt": False,
            "supports_multi_shot": False,
            "supports_seed": False,
            "prompt_max_length": _PROMPT_LIMIT,
            "negative_prompt_max_length": _PROMPT_LIMIT,
        }


def compatible_models(settings: Settings) -> Iterator[CompatibleModel]:
    for name in getattr(settings, "openai_text_models", "").split(","):
        if name:
            yield CompatibleModel("text", name)
    for name in getattr(settings, "openai_image_models", "").split(","):
        if name:
            yield CompatibleModel("image", name)


def _inline_image(resp: httpx.Response) -> ProviderResult:
    # 不将网关返回的任意 URL 交给 worker 下载，也不向持久层传递大段 base64。
    try:
        payload = resp.json()
        data = payload.get("data") if isinstance(payload, dict) else None
        item = data[0] if isinstance(data, list) and len(data) == 1 else None
        encoded = item.get("b64_json") if isinstance(item, dict) else None
        if not isinstance(encoded, str):
            raise ValueError
        raw = base64.b64decode(encoded, validate=True)
        with Image.open(BytesIO(raw), formats=("PNG", "JPEG", "WEBP")) as image:
            if not image.format:
                raise ValueError
            asset = ProviderResultAsset(
                bytes_or_url=raw,
                mime_type=Image.MIME[image.format],
                width=image.width,
                height=image.height,
                duration_seconds=None,
            )
    except (ValueError, OSError, Image.DecompressionBombError) as exc:
        raise ProviderError(
            INTERNAL, "网关应返回一张 b64_json 格式的 PNG、JPEG 或 WebP 图片"
        ) from exc
    return ProviderResult(assets=[asset], raw_response={"count": 1})


class OpenAICompatibleProvider(BaseProvider):
    name: ClassVar[str] = "openai_compatible"
    supports: ClassVar[set[GenerationKind]] = {"text_generation", "text_to_image"}
    is_async: ClassVar[bool] = False

    def __init__(self, settings: Settings, model: CompatibleModel) -> None:
        self._model = model
        self._timeout = 600 if model.capability == "image" else 180
        self._base_url = settings.openai_base_url
        self._key = settings.openai_api_key
        self._proxy = settings.openai_proxy

    def validate_options(self, params: Mapping[str, object], *, has_inputs: bool) -> None:
        if has_inputs:
            raise ValueError("该模型只支持文本输入")
        if params.keys() - {"n"} or str(params.get("n", 1)) != "1":
            raise ValueError("该模型仅支持单次生成一个结果，不支持额外参数")

    async def generate(self, request: GenerationRequest) -> ProviderResult:
        try:
            self.validate_options(request.params, has_inputs=bool(request.input_assets))
        except ValueError as exc:
            raise ProviderError(INVALID_REQUEST, str(exc)) from exc
        prompt = request.prompt.strip()
        if not prompt or len(prompt) > _PROMPT_LIMIT:
            raise ProviderError(INVALID_REQUEST, f"提示词长度应为 1–{_PROMPT_LIMIT} 个字符")

        body: dict[str, Any] = {"model": self._model.upstream_id}
        image = self._model.capability == "image"
        if image:
            endpoint = "images/generations"
            body.update(prompt=prompt, n=1)
        else:
            endpoint = "chat/completions"
            body["messages"] = [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": prompt},
            ]

        key = self._key.get_secret_value().strip()
        headers = {"Authorization": f"Bearer {key}"} if key else {}
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout, proxy=self._proxy.get_secret_value() or None
            ) as client:
                resp = await client.post(f"{self._base_url}/{endpoint}", headers=headers, json=body)
        except httpx.RequestError as exc:
            raise ProviderError(UPSTREAM_UNAVAILABLE, "无法连接模型网关") from exc

        if resp.status_code != 200:
            # 复用平台已有的 OpenAI 错误码映射，但不记录第三方网关的错误正文或头部。
            try:
                raise_for_ucloud_status(resp, detect_content_filter=True)
            except ProviderError as exc:
                raise ProviderError(
                    exc.error_code,
                    f"模型网关返回 HTTP {resp.status_code}",
                    http_status=resp.status_code,
                ) from None
        if image:
            return await asyncio.to_thread(_inline_image, resp)
        return parse_chat_completion(resp, {})

    async def fetch_status(self, external_id: str) -> ProviderStatus:
        raise NotImplementedError("OpenAI compatible models are synchronous")

    async def cancel(self, external_id: str) -> None:
        raise NotImplementedError("OpenAI compatible models are synchronous")
