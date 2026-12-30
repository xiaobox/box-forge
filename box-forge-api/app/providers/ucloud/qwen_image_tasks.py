"""Qwen Image 3.0 image tasks and sync adapter; never retry a paid submission."""

from __future__ import annotations

from typing import Any, ClassVar

import httpx

from app.providers.base import (
    GenerationKind,
    GenerationRequest,
    ProviderResult,
    ProviderResultAsset,
    ProviderStatus,
    ProviderTask,
)
from app.providers.exceptions import (
    INTERNAL,
    INVALID_REQUEST,
    UPSTREAM_NETWORK_EXCEPTIONS,
    ProviderError,
    is_retryable_provider_error,
    raise_for_ucloud_status,
    upstream_network_error,
)
from app.providers.ucloud.qwen_image import (
    QWEN_IMAGE_ONLY_INSTRUCTION,
    build_qwen_image_3_task_body,
    validate_qwen_image_3_request,
)
from app.providers.ucloud_gateway import UCloudGatewayProvider
from app.providers.ucloud_image import UCloudImageProvider, extract_modelverse_trace_headers
from app.providers.ucloud_video import (
    _ucloud_task_failure_error_code,
    safe_ucloud_non_json_response,
)


def _non_retryable_submission(exc: ProviderError) -> ProviderError:
    """Lost POST responses may already have generated images; preserve evidence, stop retry."""
    if not is_retryable_provider_error(exc):
        return exc
    return ProviderError(
        INTERNAL,
        f"图片请求结果未确认；为避免重复生成，未自动重试。{exc.message}",
        raw=exc.raw,
        response_headers=exc.response_headers,
        http_status=exc.http_status,
    )


def _instruction_diagnostic(raw: dict[str, Any], request: GenerationRequest) -> dict[str, Any]:
    if request.input_assets and not request.prompt.strip():
        return {**raw, "effective_instruction": QWEN_IMAGE_ONLY_INSTRUCTION}
    return raw


class _QwenImageTaskStatus(UCloudGatewayProvider):
    """Persisted task retrieval is independent of the mode for new submissions."""

    status_timeout: ClassVar[float] = 60.0

    async def fetch_status(self, external_id: str) -> ProviderStatus:
        if not external_id.strip():
            raise ProviderError(INVALID_REQUEST, "image task_id is required")
        try:
            async with httpx.AsyncClient(
                **self._client_kwargs(timeout=self.status_timeout)
            ) as http:
                resp = await http.get(
                    f"{self._base_url}/v1/tasks/status",
                    headers={"Authorization": f"Bearer {self._api_key}"},
                    params={"task_id": external_id},
                )
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc
        trace = extract_modelverse_trace_headers(resp.headers)
        if resp.status_code != 200:
            raise_for_ucloud_status(resp, response_headers=trace, detect_content_filter=True)
        try:
            data = resp.json()
        except ValueError:
            return _failed_status(
                "malformed JSON image status response",
                safe_ucloud_non_json_response(resp),
                trace,
                resp.status_code,
            )
        return _image_task_status(data, trace, resp.status_code, external_id)


class UCloudQwenImage3SyncProvider(_QwenImageTaskStatus, UCloudImageProvider):
    """Keep existing sync transport/PNG parsing, with family-only timeout and retry protection."""

    name: ClassVar[str] = "ucloud_qwen_image_3"
    default_timeout: ClassVar[float] = 600.0

    def _validate_prompt_lengths(self, request: GenerationRequest) -> GenerationRequest:
        # Preserve all user fields, including false/zero and negative-prompt whitespace.
        try:
            validate_qwen_image_3_request(request, self._entry)
        except ValueError as exc:
            raise ProviderError(INVALID_REQUEST, str(exc)) from exc
        return request

    async def generate(self, request: GenerationRequest) -> ProviderResult:
        try:
            result = await super().generate(request)
        except ProviderError as exc:
            raise _non_retryable_submission(exc) from exc
        except (ValueError, TypeError, AttributeError) as exc:
            raise ProviderError(INTERNAL, "malformed image generation response") from exc
        items = result.raw_response.get("data")
        if (
            not isinstance(items, list)
            or not items
            or any(
                not isinstance(item, dict)
                or not isinstance(item.get("url"), str)
                or not item["url"].strip()
                for item in items
            )
        ):
            raise ProviderError(
                INTERNAL, "image generation response missing valid urls", raw=result.raw_response
            )
        result.raw_response = _instruction_diagnostic(result.raw_response, request)
        return result


class UCloudQwenImage3Provider(_QwenImageTaskStatus):
    name: ClassVar[str] = "ucloud_qwen_image_3"
    supports: ClassVar[set[GenerationKind]] = {"text_to_image"}
    is_async: ClassVar[bool] = True
    default_timeout: ClassVar[float] = 60.0

    async def generate(self, request: GenerationRequest) -> ProviderTask:
        try:
            body = build_qwen_image_3_task_body(request, self._entry)
        except ValueError as exc:
            raise ProviderError(INVALID_REQUEST, str(exc)) from exc
        try:
            async with httpx.AsyncClient(**self._client_kwargs()) as http:
                resp = await http.post(
                    f"{self._base_url}/v1/tasks/submit",
                    headers={
                        "Authorization": f"Bearer {self._api_key}",
                        "Content-Type": "application/json",
                    },
                    json=body,
                )
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise _non_retryable_submission(upstream_network_error(exc)) from exc
        trace = extract_modelverse_trace_headers(resp.headers)
        try:
            if resp.status_code != 200:
                raise_for_ucloud_status(resp, response_headers=trace, detect_content_filter=True)
        except ProviderError as exc:
            raise _non_retryable_submission(exc) from exc
        try:
            data = resp.json()
        except ValueError as exc:
            raise ProviderError(
                INTERNAL,
                "malformed JSON image submit response",
                raw=safe_ucloud_non_json_response(resp),
                response_headers=trace,
                http_status=resp.status_code,
            ) from exc
        output = data.get("output") if isinstance(data, dict) else None
        task_id = output.get("task_id") if isinstance(output, dict) else None
        if not isinstance(task_id, str) or not task_id.strip():
            raise ProviderError(
                INTERNAL,
                "image submit response missing task_id",
                raw=data if isinstance(data, dict) else None,
                response_headers=trace,
                http_status=resp.status_code,
            )
        return ProviderTask(
            external_id=task_id, raw_response=_instruction_diagnostic(data, request)
        )

    async def cancel(self, external_id: str) -> None:
        raise NotImplementedError("UCloud does not expose an image task cancel endpoint")


def _failed_status(
    message: str,
    data: dict[str, Any] | None,
    trace: dict[str, str],
    http_status: int,
    code: str = INTERNAL,
) -> ProviderStatus:
    return ProviderStatus(
        state="failed",
        progress=None,
        result=None,
        error_code=code,
        error_message=message,
        raw_response=data,
        response_headers=trace,
        http_status=http_status,
    )


def _image_task_status(
    data: Any, trace: dict[str, str], http_status: int, external_id: str
) -> ProviderStatus:
    raw = data if isinstance(data, dict) else None
    output = raw.get("output") if raw else None
    if not isinstance(output, dict) or output.get("task_id") != external_id:
        return _failed_status(
            "image status response missing or mismatched task_id", raw, trace, http_status
        )
    state = str(output.get("task_status", "")).lower()
    if state in ("pending", "running"):
        return ProviderStatus(
            state="running",
            progress=None,
            result=None,
            error_code=None,
            error_message=None,
            raw_response=raw,
            response_headers=trace,
            http_status=http_status,
        )
    if state == "success":
        urls = output.get("urls")
        if (
            not isinstance(urls, list)
            or not urls
            or any(not isinstance(url, str) or not url.strip() for url in urls)
        ):
            return _failed_status("image success without valid urls", raw, trace, http_status)
        assets = [
            ProviderResultAsset(
                bytes_or_url=url,
                mime_type="image/png",
                width=None,
                height=None,
                duration_seconds=None,
            )
            for url in urls
        ]
        return ProviderStatus(
            state="succeeded",
            progress=1.0,
            result=ProviderResult(assets=assets, raw_response=data, response_headers=trace),
            error_code=None,
            error_message=None,
            raw_response=raw,
            response_headers=trace,
            http_status=http_status,
        )
    if state == "failure":
        message = str(output.get("error_message") or "image task failed")
        code = (
            INVALID_REQUEST
            if "invalidparameter" in message.lower() or "invalid param" in message.lower()
            else _ucloud_task_failure_error_code(message)
        )
        return _failed_status(message, raw, trace, http_status, code)
    if state == "cancelled":
        return _failed_status("上游已取消图片任务（Cancelled）", raw, trace, http_status)
    return _failed_status(f"unknown image task_status: {state}", raw, trace, http_status)
