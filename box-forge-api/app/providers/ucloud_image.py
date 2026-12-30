"""UCloud AstraFlow 图像 Provider（同步 OpenAI-compatible /v1/images/generations）。

一个实例绑定一条 ModelEntry——_build_registry 在启动时为每个 image kind 的 entry 创建一个实例。
generate() 使用 entry.effective_image_builder() 构造 body，发送 sync POST，解析 data[].b64_json。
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
    INTERNAL,
    INVALID_REQUEST,
    UPSTREAM_NETWORK_EXCEPTIONS,
    ProviderError,
    raise_for_ucloud_status,
    upstream_network_error,
)
from app.providers.ucloud_gateway import UCloudGatewayProvider
from app.providers.ucloud_models import merge_defaults_into_params

_MODELVERSE_TRACE_HEADER_PREFIXES = ("x-modelverse-", "x-dsa-", "x-tt-trace")
# gpt-image 系单次请求超时的上限；run_generation 的调模型预算要放得下它
# （app/workers/job_budget.py）。
GPT_IMAGE_MAX_TIMEOUT_SECONDS = 600.0
_GPT_IMAGE_TIMEOUT_BY_QUALITY = {
    # 2026-05-25 production data showed repeated false failures right at the
    # previous low=90s / medium=180s read-timeout edges, while adjacent requests
    # often succeeded just below or slightly above those boundaries.
    "low": 150.0,
    "medium": 300.0,
    "high": 600.0,
    # GPT Image 2.5 新增两档（spec 2026-09-16 §6：xhigh 49–121s / max 80s @ n=1），
    # 与 high 同上限；n=4 时靠下方 cap 600 兜住。等满 600s 超时后，run_generation
    # 在剩余预算内继续重试（app/workers/job_budget.py）。
    "xhigh": 600.0,
    "max": 600.0,
}
# 按 quality 动态超时的 backend：gpt-image-2 + 2.5 两款（其余 gpt-image-1 / 1.5 走类默认 120s）。
_GPT_IMAGE_TIMEOUT_BACKENDS = frozenset(
    {"gpt-image-2", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"}
)


_OUTPUT_FORMAT_MIME = {
    "jpeg": "image/jpeg",
    "jpg": "image/jpeg",
    "webp": "image/webp",
}


def _parse_openai_images_response(
    data: dict[str, Any], *, output_format: Any = None
) -> list[ProviderResultAsset]:
    """OpenAI-compatible images response → ProviderResultAsset 列表。

    每个 data[] item 可能是 b64_json（直接 decode）或 url（透传，由 worker 下载）。
    mime 按提交 body 的 output_format 推断（jpeg/webp），缺省 image/png——之前硬编码
    png 会让 jpeg/webp 产物以错误 mime 入库（存储扩展名 / 浏览器嗅探都依赖它）。
    不暴露 width/height/duration。
    """
    mime = _OUTPUT_FORMAT_MIME.get(str(output_format).lower(), "image/png")
    items = data.get("data", [])
    if not items:
        raise ProviderError(INTERNAL, "empty data array in response", raw=data)

    assets: list[ProviderResultAsset] = []
    for item in items:
        b64 = item.get("b64_json")
        url_value = item.get("url")
        if b64:
            try:
                raw = (
                    b64.split(",")[-1] if isinstance(b64, str) and b64.startswith("data:") else b64
                )
                img_bytes = base64.b64decode(raw)
            except Exception as exc:
                raise ProviderError(INTERNAL, f"base64 decode failed: {exc}", raw=data) from exc
            assets.append(
                ProviderResultAsset(
                    bytes_or_url=img_bytes,
                    mime_type=mime,
                    width=None,
                    height=None,
                    duration_seconds=None,
                )
            )
        elif url_value:
            assets.append(
                ProviderResultAsset(
                    bytes_or_url=str(url_value),
                    mime_type=mime,
                    width=None,
                    height=None,
                    duration_seconds=None,
                )
            )
        else:
            raise ProviderError(INTERNAL, "data item missing b64_json and url", raw=data)
    return assets


def extract_modelverse_trace_headers(headers: httpx.Headers) -> dict[str, str]:
    """Pull only the trace/debug headers UCloud emits, not the full header dump.

    Whitelist by prefix to avoid leaking unrelated headers (TLS / cache control / etc).
    Lowercases keys for stable JSON comparison downstream.
    """
    return {
        k.lower(): v
        for k, v in headers.items()
        if k.lower().startswith(_MODELVERSE_TRACE_HEADER_PREFIXES)
    }


class UCloudImageProvider(UCloudGatewayProvider):
    name: ClassVar[str] = "ucloud_image"
    supports: ClassVar[set[GenerationKind]] = {"text_to_image"}
    is_async: ClassVar[bool] = False
    default_timeout: ClassVar[float] = 120.0

    def _timeout_for_request(self, request: GenerationRequest) -> float:
        if self._entry.backend_model_id not in _GPT_IMAGE_TIMEOUT_BACKENDS:
            return self._timeout
        quality = str(request.params.get("quality", "medium")).lower()
        base = _GPT_IMAGE_TIMEOUT_BY_QUALITY.get(quality, 300.0)
        # 批量出图耗时随图片数量增加，按数量延长超时并设置上限。
        try:
            n = int(request.params.get("n") or 1)
        except (TypeError, ValueError):
            n = 1
        return min(GPT_IMAGE_MAX_TIMEOUT_SECONDS, base * max(1, n))

    async def generate(self, request: GenerationRequest) -> ProviderResult:
        request = self._validate_prompt_lengths(request)
        # default merge 在 builder 之前（缺省兜底进 params 副本，跳过 ui_only_params）。
        # builder 是 last-mile，merge 之后不再碰 body——与 ucloud_video 同范式。
        try:
            request = merge_defaults_into_params(request, self._entry)
            body = self._entry.effective_image_builder()(request, self._entry)
        except ValueError as exc:
            raise ProviderError(INVALID_REQUEST, str(exc)) from exc

        if self._entry.multipart_edit:
            return await self._generate_multipart_edit(body, request)

        timeout = self._timeout_for_request(request)
        # endpoint_path 非空 → 走专属端点（如 /v1/flux-kontext-pro），不带 OpenAI 路径
        endpoint = self._entry.endpoint_path or "/v1/images/generations"
        url = f"{self._base_url}{endpoint}"
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }

        try:
            async with httpx.AsyncClient(**self._client_kwargs(timeout=timeout)) as http:
                resp = await http.post(url, headers=headers, json=body)
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc

        trace_headers = extract_modelverse_trace_headers(resp.headers)

        if resp.status_code != 200:
            self._raise_for_status(resp, trace_headers)

        data = resp.json()
        assets = _parse_openai_images_response(data, output_format=body.get("output_format"))
        return ProviderResult(assets=assets, raw_response=data, response_headers=trace_headers)

    async def _generate_multipart_edit(
        self, body: dict[str, Any], request: GenerationRequest
    ) -> ProviderResult:
        """OpenAI gpt-image edits 路径：/v1/images/edits + multipart。

        直接从 request.input_assets 拿 raw_bytes（worker 已下载并缓存），
        不再绕一圈 URL 下载——避免公网可达性依赖。
        """
        body.pop("images", None)  # builder 旧路径残留，不用
        if not request.input_assets:
            raise ProviderError(INVALID_REQUEST, "multipart edit requires at least 1 input image")

        files: list[tuple[str, tuple[str, bytes, str]]] = []
        for i, asset in enumerate(request.input_assets):
            data = asset.raw_bytes
            if not data:
                raise ProviderError(
                    INTERNAL,
                    f"input_asset {asset.asset_id} missing raw_bytes (worker should pre-fetch)",
                )
            mime = (asset.mime_type or "image/png").split(";")[0].strip()
            if not mime.startswith("image/"):
                mime = "image/png"
            ext = mime.split("/")[-1] or "png"
            files.append(("image[]", (f"reference_{i}.{ext}", data, mime)))

        # 其余字段作 form data；multipart 不接受 JSON-style nested 值
        form_data: dict[str, str] = {k: str(v) for k, v in body.items()}

        edit_url = f"{self._base_url}/v1/images/edits"
        headers = {"Authorization": f"Bearer {self._api_key}"}
        timeout = self._timeout_for_request(request)
        try:
            async with httpx.AsyncClient(**self._client_kwargs(timeout=timeout)) as http:
                resp = await http.post(edit_url, headers=headers, files=files, data=form_data)
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc

        trace_headers = extract_modelverse_trace_headers(resp.headers)
        if resp.status_code != 200:
            self._raise_for_status(resp, trace_headers)

        data = resp.json()
        assets = _parse_openai_images_response(data, output_format=body.get("output_format"))
        return ProviderResult(assets=assets, raw_response=data, response_headers=trace_headers)

    async def fetch_status(self, external_id: str) -> ProviderStatus:
        raise NotImplementedError("UCloudImageProvider is sync; fetch_status not used")

    async def cancel(self, external_id: str) -> None:
        raise NotImplementedError("UCloudImageProvider is sync; cancel not used")

    def _raise_for_status(
        self, resp: httpx.Response, response_headers: dict[str, str] | None = None
    ) -> None:
        raise_for_ucloud_status(
            resp,
            response_headers=response_headers,
            detect_content_filter=True,
        )
