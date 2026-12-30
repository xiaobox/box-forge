"""UCloud AstraFlow Gemini 系图像 Provider。

不同于 OpenAI-兼容 /v1/images/generations：
- URL: {base}/v1beta/models/{backend_model_id}:generateContent
- Header: x-goog-api-key: {api_key}（不是 Authorization: Bearer）
- Body: {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {...}}
- Response: candidates[].content.parts[].inlineData.{mimeType, data(base64)}
"""

from __future__ import annotations

import base64
from typing import Any, ClassVar

import httpx

from app.providers.base import (
    GenerationKind,
    GenerationRequest,
    ProviderResult,
    ProviderResultAsset,
    ProviderStatus,
)
from app.providers.exceptions import (
    CONTENT_FILTERED,
    INTERNAL,
    INVALID_REQUEST,
    UPSTREAM_NETWORK_EXCEPTIONS,
    ProviderError,
    raise_for_ucloud_status,
    upstream_network_error,
)
from app.providers.ucloud_gateway import UCloudGatewayProvider
from app.providers.ucloud_image import extract_modelverse_trace_headers

CONTENT_FILTER_FINISH_REASONS = frozenset(
    {
        "SAFETY",
        "BLOCKLIST",
        "PROHIBITED_CONTENT",
        "SPII",
        "RECITATION",
        "IMAGE_SAFETY",
        "IMAGE_PROHIBITED_CONTENT",
    }
)


class UCloudGeminiImageProvider(UCloudGatewayProvider):
    name: ClassVar[str] = "ucloud_gemini_image"
    supports: ClassVar[set[GenerationKind]] = {"text_to_image"}
    is_async: ClassVar[bool] = False
    default_timeout: ClassVar[float] = 300.0

    def _build_body(
        self, request: GenerationRequest, image_parts: list[dict[str, Any]]
    ) -> dict[str, Any]:
        parts: list[dict[str, Any]] = [{"text": request.prompt}]
        parts.extend(image_parts)
        body: dict[str, Any] = {
            "contents": [{"parts": parts}],
            "generationConfig": {
                "responseModalities": ["IMAGE"],
            },
        }
        # imageConfig 支持 aspectRatio 与 imageSize（1K/2K/4K）。
        # 文档示例字段名是 imageSize（驼峰），但 supported_params 用同名 string；保持一致。
        image_config: dict[str, Any] = {}
        if "aspect_ratio" in request.params:
            image_config["aspectRatio"] = request.params["aspect_ratio"]
        if "imageSize" in request.params:
            image_config["imageSize"] = request.params["imageSize"]
        if image_config:
            body["generationConfig"]["imageConfig"] = image_config
        return body

    async def _fetch_image_parts(self, request: GenerationRequest) -> list[dict[str, Any]]:
        """把 input_assets 转 base64 → inline_data parts。

        优先用 worker 已缓存的 raw_bytes（不重复下载，不依赖公网 URL）。
        Gemini API 不接受 file_uri/URL，必须 inline 整张图。
        """
        if not request.input_assets:
            return []
        out: list[dict[str, Any]] = []
        for asset in request.input_assets:
            if asset.raw_bytes:
                data = asset.raw_bytes
                mime = (asset.mime_type or "image/png").split(";")[0].strip()
            else:
                async with httpx.AsyncClient(**self._client_kwargs()) as http:
                    try:
                        resp = await http.get(asset.presigned_url)
                    except UPSTREAM_NETWORK_EXCEPTIONS as exc:
                        raise upstream_network_error(
                            exc, context="failed to download input_asset"
                        ) from exc
                    if resp.status_code != 200:
                        raise ProviderError(
                            INTERNAL,
                            f"input_asset download failed: status={resp.status_code}",
                        )
                    data = resp.content
                    mime = resp.headers.get("content-type", "image/png").split(";")[0].strip()
            if not mime.startswith("image/"):
                mime = "image/png"
            b64 = base64.b64encode(data).decode("ascii")
            out.append({"inlineData": {"mimeType": mime, "data": b64}})
        return out

    async def generate(self, request: GenerationRequest) -> ProviderResult:
        request = self._validate_prompt_lengths(request)
        image_parts = await self._fetch_image_parts(request)
        body = self._build_body(request, image_parts)
        url = f"{self._base_url}/v1beta/models/{self._entry.backend_model_id}:generateContent"
        headers = {
            "x-goog-api-key": self._api_key,
            "Content-Type": "application/json",
        }

        try:
            async with httpx.AsyncClient(**self._client_kwargs()) as http:
                resp = await http.post(url, headers=headers, json=body)
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc

        trace_headers = extract_modelverse_trace_headers(resp.headers)
        if resp.status_code != 200:
            self._raise_for_status(resp, trace_headers)

        try:
            raw_data: Any = resp.json()
        except ValueError as exc:
            raise ProviderError(
                INTERNAL,
                "malformed JSON response",
                raw={"response_text": resp.text},
                response_headers=trace_headers,
                http_status=resp.status_code,
            ) from exc
        if not isinstance(raw_data, dict):
            raise ProviderError(
                INTERNAL,
                "unexpected non-object response",
                raw={"response": raw_data},
                response_headers=trace_headers,
                http_status=resp.status_code,
            )
        data: dict[str, Any] = raw_data
        candidates = data.get("candidates", [])
        if not isinstance(candidates, list):
            raise ProviderError(
                INTERNAL,
                "invalid candidates payload",
                raw=data,
                response_headers=trace_headers,
                http_status=resp.status_code,
            )
        if not candidates:
            prompt_feedback = data.get("promptFeedback")
            raw_block_reason = (
                prompt_feedback.get("blockReason") if isinstance(prompt_feedback, dict) else None
            )
            block_reason = str(raw_block_reason).strip() if raw_block_reason is not None else ""
            if block_reason:
                raise ProviderError(
                    CONTENT_FILTERED,
                    f"prompt blocked; blockReason={block_reason}",
                    raw=data,
                    response_headers=trace_headers,
                    http_status=resp.status_code,
                )
            raise ProviderError(
                INTERNAL,
                "empty candidates array",
                raw=data,
                response_headers=trace_headers,
                http_status=resp.status_code,
            )

        assets: list[ProviderResultAsset] = []
        for cand in candidates:
            if not isinstance(cand, dict):
                continue
            # `or {}` 防 content 整个是 null；`or []` 防 parts 是 null
            # （Gemini 在 SAFETY block / 编辑失败时会返回 parts:null + finishReason）
            content = cand.get("content") or {}
            if not isinstance(content, dict):
                continue
            parts = content.get("parts") or []
            if not isinstance(parts, list):
                continue
            inline_data = next(
                (p.get("inlineData") for p in parts if isinstance(p, dict) and "inlineData" in p),
                None,
            )
            if not isinstance(inline_data, dict):
                continue
            b64 = inline_data.get("data")
            mime = inline_data.get("mimeType", "image/png")
            if not b64:
                continue
            try:
                img_bytes = base64.b64decode(b64)
            except Exception as exc:
                raise ProviderError(
                    INTERNAL,
                    f"base64 decode failed: {exc}",
                    raw=data,
                    response_headers=trace_headers,
                    http_status=resp.status_code,
                ) from exc
            assets.append(
                ProviderResultAsset(
                    bytes_or_url=img_bytes,
                    mime_type=mime,
                    width=None,
                    height=None,
                    duration_seconds=None,
                )
            )

        if not assets:
            finish_reasons = [c.get("finishReason") for c in candidates if isinstance(c, dict)]
            normalized_finish_reasons = {
                str(reason).strip().upper() for reason in finish_reasons if reason
            }
            error_code = (
                CONTENT_FILTERED
                if normalized_finish_reasons & CONTENT_FILTER_FINISH_REASONS
                else INVALID_REQUEST
            )
            raise ProviderError(
                error_code,
                f"no image returned; finishReasons={finish_reasons}",
                raw=data,
                response_headers=trace_headers,
                http_status=resp.status_code,
            )

        return ProviderResult(
            assets=assets,
            raw_response=data,
            response_headers=trace_headers,
        )

    async def fetch_status(self, external_id: str) -> ProviderStatus:
        raise NotImplementedError("UCloudGeminiImageProvider is sync; fetch_status not used")

    async def cancel(self, external_id: str) -> None:
        raise NotImplementedError("UCloudGeminiImageProvider is sync; cancel not used")

    def _raise_for_status(
        self, resp: httpx.Response, response_headers: dict[str, str] | None = None
    ) -> None:
        # detect_content_filter=False: Gemini 路径单独走 candidates[].finishReason
        # 来识别内容过滤（在 generate() 主路径里），HTTP 400 一律 INVALID_REQUEST。
        raise_for_ucloud_status(resp, response_headers=response_headers)
