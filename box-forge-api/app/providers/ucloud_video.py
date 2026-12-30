"""UCloud AstraFlow 视频 Provider（异步 /v1/tasks/submit + /v1/tasks/status）。

一个实例绑定一条 ModelEntry。提交时用 entry.effective_video_builder() 构造 body；
轮询 status，把 UCloud 的 task_status 映射到 ProviderStatus.state。

UCloud 没有 cancel endpoint——cancel() raise NotImplementedError。
"""

from __future__ import annotations

import re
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
    CONTENT_FILTERED,
    INTERNAL,
    INVALID_REQUEST,
    UPSTREAM_NETWORK_EXCEPTIONS,
    ProviderError,
    is_sensitive_content,
    raise_for_ucloud_status,
    upstream_network_error,
)
from app.providers.ucloud_gateway import UCloudGatewayProvider
from app.providers.ucloud_image import extract_modelverse_trace_headers
from app.providers.ucloud_models import merge_defaults_into_params

_NON_JSON_RESPONSE_PREFIX_BYTES = 2048
_BEARER_CREDENTIAL_RE = re.compile(r"(?i)\bbearer\s+[^\s\"'<>]+")
_NAMED_CREDENTIAL_RE = re.compile(
    r"""(?ix)
    ["']?
    (?:
        authorization|api[-_]?key|access[-_]?token|refresh[-_]?token|
        security[-_]?token|token|secret|password|credential|signature|cookie|session
    )
    ["']?\s*[:=]\s*
    (?:["'][^"']*["']|[^\s,;&<>]+)
    """
)
_LONG_OPAQUE_DATA_RE = re.compile(r"[A-Za-z0-9_+/=-]{80,}")
_VIDEO_DIMENSION_RANGE_ERROR_RE = re.compile(
    r"\bthe video (?:width|height) should not be less than \d+px and larger than \d+px\b",
    re.IGNORECASE,
)


def safe_ucloud_non_json_response(resp: httpx.Response) -> dict[str, Any]:
    """Keep a bounded, redacted excerpt for HTTP 200 responses that are not JSON.

    Async gateway failures occasionally return an empty body, an HTML proxy page,
    or truncated JSON with HTTP 200.  The excerpt is useful evidence, but arbitrary
    upstream text must not copy credentials or multi-megabyte base64 into alerts/DB.
    """
    content = resp.content
    prefix = content[:_NON_JSON_RESPONSE_PREFIX_BYTES]
    encoding = resp.encoding or "utf-8"
    try:
        response_text = prefix.decode(encoding, errors="replace")
    except LookupError:
        response_text = prefix.decode("utf-8", errors="replace")
    response_text = _BEARER_CREDENTIAL_RE.sub("<redacted bearer credential>", response_text)
    response_text = _NAMED_CREDENTIAL_RE.sub("<redacted credential>", response_text)
    response_text = _LONG_OPAQUE_DATA_RE.sub("<redacted opaque data>", response_text)
    return {
        "response_text": response_text,
        "response_bytes": len(content),
        "truncated": len(content) > _NON_JSON_RESPONSE_PREFIX_BYTES,
    }


def _ucloud_task_status_to_provider_status(
    data: Any,
    trace_headers: dict[str, str],
    http_status: int | None = None,
) -> ProviderStatus:
    """UCloud /v1/tasks/status response → ProviderStatus。

    task_status 字段四态映射：pending/running/unknown → running；
    success → succeeded（urls 缺失则降级为 failed/INTERNAL）；
    failure → failed；其他 → failed/INTERNAL with 字面 status。
    """
    output = data.get("output", {}) if isinstance(data, dict) else {}
    task_status = str(output.get("task_status", "")).lower()
    raw = data if isinstance(data, dict) else None

    if task_status in ("pending", "running", "unknown"):
        return ProviderStatus(
            state="running",
            progress=None,
            result=None,
            error_code=None,
            error_message=None,
            raw_response=raw,
            response_headers=trace_headers or None,
            http_status=http_status,
        )
    # 终态也必须带上 status 原文 + trace headers：上游（MiniMax-H3 等）会给
    # opaque 的 "task failed"，原文里的 submit/finish_time 是事后取证唯一材料。
    if task_status == "success":
        urls = output.get("urls") or []
        if not urls:
            return ProviderStatus(
                state="failed",
                progress=None,
                result=None,
                error_code=INTERNAL,
                error_message="success without urls",
                raw_response=raw,
                response_headers=trace_headers,
                http_status=http_status,
            )
        assets = [
            ProviderResultAsset(
                bytes_or_url=str(u),
                mime_type="video/mp4",
                width=None,
                height=None,
                duration_seconds=None,
            )
            for u in urls
        ]
        return ProviderStatus(
            state="succeeded",
            progress=1.0,
            result=ProviderResult(assets=assets, raw_response=data, response_headers=trace_headers),
            error_code=None,
            error_message=None,
            raw_response=raw,
            response_headers=trace_headers,
            http_status=http_status,
        )
    if task_status == "failure":
        msg = str(output.get("error_message", "task failed"))
        return ProviderStatus(
            state="failed",
            progress=None,
            result=None,
            error_code=_ucloud_task_failure_error_code(msg),
            error_message=msg,
            raw_response=raw,
            response_headers=trace_headers,
            http_status=http_status,
        )
    return ProviderStatus(
        state="failed",
        progress=None,
        result=None,
        error_code=INTERNAL,
        error_message=f"unknown task_status: {task_status}",
        raw_response=raw,
        response_headers=trace_headers,
        http_status=http_status,
    )


class UCloudVideoProvider(UCloudGatewayProvider):
    name: ClassVar[str] = "ucloud_video"
    supports: ClassVar[set[GenerationKind]] = {"text_to_video", "image_to_video"}
    is_async: ClassVar[bool] = True
    default_timeout: ClassVar[float] = 60.0

    async def generate(self, request: GenerationRequest) -> ProviderTask:
        request = self._validate_prompt_lengths(request)
        # default merge 在 builder 之前（缺省兜底进 params 副本，跳过 ui_only_params）。
        # builder 是 last-mile：它的省略 / 删除逻辑是最终裁决，merge 之后不再碰 body
        # （Kling-O3 base 模式刻意不发 aspect_ratio/duration 曾被 post-merge 塞回）。
        request = merge_defaults_into_params(request, self._entry)
        try:
            body = self._entry.effective_video_builder()(request, self._entry)
        except ValueError as exc:
            raise ProviderError(INVALID_REQUEST, str(exc)) from exc

        url = f"{self._base_url}/v1/tasks/submit"
        headers = {
            "Authorization": f"Bearer {self._api_key}",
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
            data = resp.json()
        except ValueError as exc:
            raise ProviderError(
                INTERNAL,
                "malformed JSON submit response",
                raw=safe_ucloud_non_json_response(resp),
                response_headers=trace_headers,
                http_status=resp.status_code,
            ) from exc
        try:
            task_id = data["output"]["task_id"]
        except (KeyError, TypeError) as exc:
            raise ProviderError(
                INTERNAL,
                f"unparseable submit response: {exc}",
                raw=data,
                response_headers=trace_headers,
                http_status=resp.status_code,
            ) from exc
        return ProviderTask(external_id=str(task_id), raw_response=data)

    async def fetch_status(self, external_id: str) -> ProviderStatus:
        url = f"{self._base_url}/v1/tasks/status"
        headers = {"Authorization": f"Bearer {self._api_key}"}

        try:
            async with httpx.AsyncClient(**self._client_kwargs()) as http:
                resp = await http.get(url, headers=headers, params={"task_id": external_id})
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc

        trace_headers = extract_modelverse_trace_headers(resp.headers)

        if resp.status_code != 200:
            self._raise_for_status(resp, trace_headers)

        try:
            data = resp.json()
        except ValueError:
            return ProviderStatus(
                state="failed",
                progress=None,
                result=None,
                error_code=INTERNAL,
                error_message="malformed JSON status response",
                raw_response=safe_ucloud_non_json_response(resp),
                response_headers=trace_headers or None,
                http_status=resp.status_code,
            )
        return _ucloud_task_status_to_provider_status(data, trace_headers, resp.status_code)

    async def cancel(self, external_id: str) -> None:
        raise NotImplementedError("UCloud does not expose a task cancel endpoint")

    def _raise_for_status(
        self, resp: httpx.Response, response_headers: dict[str, str] | None = None
    ) -> None:
        raise_for_ucloud_status(
            resp,
            response_headers=response_headers,
            detect_content_filter=True,
            remap_wrapped_5xx=_looks_like_wrapped_invalid_request,
        )


def _looks_like_wrapped_invalid_request(message: str) -> bool:
    msg = message.lower()
    # Hailuo 把上游参数错误包成网关 HTTP 500：真正的业务码与原因藏在
    # metadata.details 的转义 JSON 中。只认明确的 2013 + prompt-too-long 组合，
    # 不把普通内部 500 扩大映射成用户输入错误。
    compact = "".join(msg.replace("\\", "").split())
    return (
        "status code: 400" in msg
        or "invalidparameter" in msg
        or '"type":"badrequest"' in msg
        or '"type": "badrequest"' in msg
        or ('"status_code":2013' in compact and "promptistoolong" in compact)
    )


def _ucloud_task_failure_error_code(message: str) -> str:
    msg = message.lower()
    # 异步失败消息也可能包含上游内容审核码。
    if (
        is_sensitive_content(message)
        or "datainspectionfailed" in msg
        or "green net check" in msg
        or "content filter" in msg
        or "policy" in msg
        or "safety" in msg
        or ("filtered out" in msg and "usage guidelines" in msg)
    ):
        return CONTENT_FILTERED
    if (
        "imagedownloadfailure" in msg
        or "videodownloadfailure" in msg
        or "audiodownloadfailure" in msg
        or "downloadfailure" in msg
        or "media download failed" in msg
        or "duration can not longer than" in msg
        or "duration cannot longer than" in msg
        or "tail image is not supported with video input" in msg
        or "video fps should not be lower than" in msg
        or _VIDEO_DIMENSION_RANGE_ERROR_RE.search(message) is not None
        or "prompt: size must be between" in msg
        or (
            ".audio_url: invalid param: audio duration " in msg
            and "expected [2000, 15000] ms" in msg
        )
    ):
        return INVALID_REQUEST
    return INTERNAL
