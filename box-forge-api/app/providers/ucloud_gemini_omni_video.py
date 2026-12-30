"""Gemini Omni 视频编辑使用 interactions 协议，输入和输出采用内联 base64。"""

from __future__ import annotations

import base64
from typing import Any, ClassVar
from urllib.parse import urlparse

import httpx

from app.providers.base import (
    GenerationKind,
    GenerationRequest,
    InputAsset,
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
    UPSTREAM_UNAVAILABLE,
    ProviderError,
    raise_for_ucloud_status,
    upstream_network_error,
)
from app.providers.ucloud_gateway import UCloudGatewayProvider
from app.providers.ucloud_image import extract_modelverse_trace_headers
from app.providers.ucloud_models import merge_defaults_into_params
from app.providers.ucloud_video import safe_ucloud_non_json_response

MAX_EDIT_VIDEO_INPUT_BYTES = 20 * 1024 * 1024
MAX_EDIT_IMAGE_INPUT_BYTES = 10 * 1024 * 1024


def strip_base64_fields(obj: Any) -> Any:
    """把响应里的 base64 data 字段换成长度标记。

    raw_response 会进日志与 DB——interactions 响应的 steps 里既回显输入视频
    又装输出视频（单条就是 MB 级），不剥会撑爆两者。
    """
    if isinstance(obj, dict):
        return {
            k: (
                f"<base64 {len(v)} chars>"
                if k == "data" and isinstance(v, str) and len(v) > 256
                else strip_base64_fields(v)
            )
            for k, v in obj.items()
        }
    if isinstance(obj, list):
        return [strip_base64_fields(x) for x in obj]
    return obj


# Google canonical error code（https://cloud.google.com/apis/design/errors#error_codes）；
# 只收窄到本模块生产观测过的两个——3=INVALID_ARGUMENT、14=UNAVAILABLE。
# 7=PERMISSION_DENIED、8=RESOURCE_EXHAUSTED 未观测到，不用管，落 substring 兜底逻辑。
_GOOGLE_CANONICAL_INVALID_ARGUMENT = 3
_GOOGLE_CANONICAL_UNAVAILABLE = 14
_SPEECH_EDIT_UNAVAILABLE = "unable to process speech edits"
# 顶层 errors[].code：上游 2026-08-21 起新增的语义化错误码，生产观测过三种。
# 它比 steps[].error.code 的数字 canonical code 精确——content_blocked 在 steps 里
# 同样是 code 3，按数字判会误成"参数非法"。
_TOP_LEVEL_ERROR_CODE_MAP: dict[str, str] = {
    "content_blocked": CONTENT_FILTERED,
    "recitation": CONTENT_FILTERED,
    "service_unavailable": UPSTREAM_UNAVAILABLE,
}


def _top_level_error(data: dict[str, Any]) -> tuple[str | None, str | None]:
    for err in data.get("errors") or []:
        if isinstance(err, dict) and err.get("code"):
            msg = err.get("message")
            return str(err["code"]).lower(), (str(msg) if msg else None)
    return None, None


def _extract_step_error(data: dict[str, Any]) -> tuple[str, str]:
    """从 steps[].error 提取失败信息。

    判定优先级：顶层 errors[].code（语义化）> 语音编辑 substring > steps 数字
    canonical code > 通用 substring 兜底。message 本身可能不含任何可匹配的英文
    关键词（例如上游回中文提示），所以结构化 code 永远排在 substring 前面。"""
    top_code, top_msg = _top_level_error(data)
    mapped_top = _TOP_LEVEL_ERROR_CODE_MAP.get(top_code or "")
    for step in reversed(data.get("steps") or []):
        if not isinstance(step, dict):
            continue
        err = step.get("error")
        if isinstance(err, dict) and err.get("message"):
            msg = str(err["message"])
            if mapped_top is not None:
                return mapped_top, msg
            # 兼容缺少 errors[] 的响应，将语音编辑限制归类为内容拦截。
            if _SPEECH_EDIT_UNAVAILABLE in msg.lower():
                return CONTENT_FILTERED, msg
            if err.get("code") == _GOOGLE_CANONICAL_INVALID_ARGUMENT:
                return INVALID_REQUEST, msg
            if err.get("code") == _GOOGLE_CANONICAL_UNAVAILABLE:
                return UPSTREAM_UNAVAILABLE, msg
            low = msg.lower()
            if "safety" in low or "policy" in low or "prohibited" in low:
                return CONTENT_FILTERED, msg
            if "invalid argument" in low or "invalid_request" in low:
                return INVALID_REQUEST, msg
            return INTERNAL, msg
    if mapped_top is not None and top_msg:
        return mapped_top, top_msg
    return INTERNAL, "task failed"


def _looks_like_wrapped_invalid_request(message: str) -> bool:
    """从 HTTP 500 包装的消息中识别不可重试的参数错误。"""
    msg = message.lower()
    return "invalid_request" in msg or "invalid argument" in msg


def _video_mime_from_content_type(content_type: str) -> str:
    """使用视频响应头的类型，缺失或无效时回退到 MP4。"""
    mime = content_type.split(";", 1)[0].strip()
    return mime if mime.lower().startswith("video/") else "video/mp4"


def _last_model_output_video(data: dict[str, Any]) -> tuple[str, str] | None:
    """跳过历史输出，提取最后一条模型输出中的视频内容及其类型。"""
    found: tuple[str, str] | None = None
    for step in data.get("steps") or []:
        if not isinstance(step, dict) or step.get("type") != "model_output":
            continue
        for content in step.get("content") or []:
            if (
                isinstance(content, dict)
                and content.get("type") == "video"
                and isinstance(content.get("data"), str)
            ):
                found = (content["data"], str(content.get("mime_type") or "video/mp4"))
    return found


def _interaction_to_provider_status(
    data: Any,
    trace_headers: dict[str, str],
    http_status: int | None = None,
) -> ProviderStatus:
    status = str(data.get("status", "")).lower() if isinstance(data, dict) else ""
    raw = strip_base64_fields(data) if isinstance(data, dict) else None
    response_headers = trace_headers or None
    # doc 提交页写 processing、查询页写 in_progress；实测只出现过 in_progress——两个都收
    if status in ("in_progress", "processing"):
        return ProviderStatus(
            state="running",
            progress=None,
            result=None,
            error_code=None,
            error_message=None,
            raw_response=raw,
            response_headers=response_headers,
            http_status=http_status,
        )
    if status == "completed":
        video = _last_model_output_video(data)
        if video is None:
            return ProviderStatus(
                state="failed",
                progress=None,
                result=None,
                error_code=INTERNAL,
                error_message="completed without video output",
                raw_response=raw,
                response_headers=response_headers,
                http_status=http_status,
            )
        b64_data, mime = video
        try:
            blob = base64.b64decode(b64_data)
        except Exception:
            return ProviderStatus(
                state="failed",
                progress=None,
                result=None,
                error_code=INTERNAL,
                error_message="invalid base64 video payload",
                raw_response=raw,
                response_headers=response_headers,
                http_status=http_status,
            )
        asset = ProviderResultAsset(
            bytes_or_url=blob,
            mime_type=mime,
            width=None,
            height=None,
            duration_seconds=None,  # persist ffprobe 探针兜底（persist.py:824）
        )
        return ProviderStatus(
            state="succeeded",
            progress=1.0,
            result=ProviderResult(
                assets=[asset],
                raw_response=strip_base64_fields(data),
                response_headers=trace_headers,
            ),
            error_code=None,
            error_message=None,
        )
    if status == "failed":
        code, msg = _extract_step_error(data)
        return ProviderStatus(
            state="failed",
            progress=None,
            result=None,
            error_code=code,
            error_message=msg,
            raw_response=raw,
            response_headers=response_headers,
            http_status=http_status,
        )
    return ProviderStatus(
        state="failed",
        progress=None,
        result=None,
        error_code=INTERNAL,
        error_message=f"unknown interaction status: {status}",
        raw_response=raw,
        response_headers=response_headers,
        http_status=http_status,
    )


class UCloudGeminiOmniVideoProvider(UCloudGatewayProvider):
    name: ClassVar[str] = "ucloud_gemini_omni_video"
    supports: ClassVar[set[GenerationKind]] = {"image_to_video"}
    is_async: ClassVar[bool] = True
    default_timeout: ClassVar[float] = 300.0

    async def generate(self, request: GenerationRequest) -> ProviderTask:
        request = self._validate_prompt_lengths(request)
        request = merge_defaults_into_params(request, self._entry)
        video_url = self._extract_video_url(request.params)
        if not video_url:
            raise ProviderError(
                INVALID_REQUEST,
                "请选择一段要修改的视频",
                raw={"model_id": self._entry.logical_id},
            )

        try:
            async with httpx.AsyncClient(**self._client_kwargs()) as http:
                video_b64, video_content_type = await self._download_b64(
                    http,
                    video_url,
                    MAX_EDIT_VIDEO_INPUT_BYTES,
                    "这段视频文件太大，请换一段 20MB 以内的片段再试",
                )
                input_parts: list[dict[str, Any]] = [
                    {
                        "type": "video",
                        "data": video_b64,
                        "mime_type": _video_mime_from_content_type(video_content_type),
                    }
                ]
                for asset in request.input_assets:
                    if not asset.asset_id:  # nil UUID 空槽占位（persist.py:977）
                        continue
                    image_b64 = await self._input_asset_b64(http, asset)
                    if image_b64:
                        input_parts.append(
                            {
                                "type": "image",
                                "data": image_b64,
                                "mime_type": asset.mime_type or "image/png",
                            }
                        )
                input_parts.append({"type": "text", "text": request.prompt})

                body = {
                    "model": self._entry.backend_model_id,
                    "input": input_parts,
                    "generation_config": {"video_config": {"task": "edit"}},
                    "background": True,
                }
                # edit 任务不发 response_format：画幅由输入决定（spec §6.3 #4）；
                # params.duration（前端编辑形态通用下发）等一律不进 body——协议无此字段。
                resp = await http.post(
                    f"{self._base_url}/v1beta/models/interactions",
                    headers={
                        "Authorization": f"Bearer {self._api_key}",
                        "Content-Type": "application/json",
                    },
                    json=body,
                )
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc

        trace_headers = extract_modelverse_trace_headers(resp.headers)
        if resp.status_code != 200:
            raise_for_ucloud_status(
                resp,
                response_headers=trace_headers,
                detect_content_filter=True,
                remap_wrapped_5xx=_looks_like_wrapped_invalid_request,
            )
        try:
            data = resp.json()
        except ValueError as exc:
            raise ProviderError(
                INTERNAL,
                "malformed JSON interactions submit response",
                raw=safe_ucloud_non_json_response(resp),
                response_headers=trace_headers,
                http_status=resp.status_code,
            ) from exc
        task_id = data.get("id") if isinstance(data, dict) else None
        if not task_id:
            raise ProviderError(
                INTERNAL,
                "unparseable interactions submit response",
                raw=strip_base64_fields(data),
                response_headers=trace_headers,
                http_status=resp.status_code,
            )
        return ProviderTask(external_id=str(task_id), raw_response=strip_base64_fields(data))

    async def fetch_status(self, external_id: str) -> ProviderStatus:
        try:
            async with httpx.AsyncClient(**self._client_kwargs()) as http:
                resp = await http.get(
                    f"{self._base_url}/v1beta/models/interactions/{external_id}",
                    headers={"Authorization": f"Bearer {self._api_key}"},
                )
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc

        trace_headers = extract_modelverse_trace_headers(resp.headers)
        if resp.status_code != 200:
            raise_for_ucloud_status(
                resp,
                response_headers=trace_headers,
                detect_content_filter=True,
                remap_wrapped_5xx=_looks_like_wrapped_invalid_request,
            )
        try:
            data = resp.json()
        except ValueError:
            return ProviderStatus(
                state="failed",
                progress=None,
                result=None,
                error_code=INTERNAL,
                error_message="malformed JSON interactions status response",
                raw_response=safe_ucloud_non_json_response(resp),
                response_headers=trace_headers or None,
                http_status=resp.status_code,
            )
        return _interaction_to_provider_status(data, trace_headers, resp.status_code)

    async def cancel(self, external_id: str) -> None:
        raise NotImplementedError("interactions endpoint does not expose cancel")

    @staticmethod
    def _extract_video_url(params: dict[str, Any]) -> str | None:
        raw = params.get("video_list")
        if isinstance(raw, list):
            for item in raw:
                if isinstance(item, dict) and item.get("video_url"):
                    return str(item["video_url"])
        return None

    async def _download_b64(
        self, http: httpx.AsyncClient, url: str, max_bytes: int, too_big_message: str
    ) -> tuple[str, str]:
        """返回 (base64, content_type)——content_type 是下载响应的原始
        Content-Type header 值（可能带 `;` 参数，可能为空串），调用方按需
        自行推断 mime_type（视频通道无 mime 信息只能靠这个）。"""
        try:
            resp = await http.get(url)
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc
        if resp.status_code != 200:
            raise ProviderError(
                INTERNAL,
                f"input download failed: HTTP {resp.status_code}",
                raw={"url_host": urlparse(url).hostname or ""},
            )
        blob = resp.content
        if len(blob) > max_bytes:
            raise ProviderError(INVALID_REQUEST, too_big_message, raw={"size_bytes": len(blob)})
        return base64.b64encode(blob).decode(), resp.headers.get("content-type", "")

    async def _input_asset_b64(self, http: httpx.AsyncClient, asset: InputAsset) -> str | None:
        # 生产真源：worker persist.py needs_inline=True 对本模型的参考图恒填 raw_bytes，
        # presigned_url 下载分支（_download_b64 那条 cap）在生产不可达——真正的防线在
        # 这里，raw_bytes / data_url 两条分支都要独立做 cap 检查（review finding 1）。
        if asset.raw_bytes:
            if len(asset.raw_bytes) > MAX_EDIT_IMAGE_INPUT_BYTES:
                raise ProviderError(
                    INVALID_REQUEST,
                    "参考图文件太大，请换一张 10MB 以内的图片",
                    raw={"size_bytes": len(asset.raw_bytes)},
                )
            return base64.b64encode(asset.raw_bytes).decode()
        if asset.data_url and "," in asset.data_url:
            payload = asset.data_url.split(",", 1)[1]
            # base64 无 padding 误差下的字节数估算，够用（cap 判定不需要精确到字节）
            estimated_bytes = len(payload) * 3 // 4
            if estimated_bytes > MAX_EDIT_IMAGE_INPUT_BYTES:
                raise ProviderError(
                    INVALID_REQUEST,
                    "参考图文件太大，请换一张 10MB 以内的图片",
                    raw={"size_bytes": estimated_bytes},
                )
            return payload
        if asset.presigned_url:
            # 生产不可达（worker 恒填 raw_bytes，见上）；保留作纵深防御 fallback。
            image_b64, _content_type = await self._download_b64(
                http,
                asset.presigned_url,
                MAX_EDIT_IMAGE_INPUT_BYTES,
                "参考图文件太大，请换一张 10MB 以内的图片",
            )
            return image_b64
        return None
