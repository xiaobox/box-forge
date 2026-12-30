"""按供应商协议解析音频。千问和 MiniMax 返回 URL，IndexTTS 返回二进制音频。"""

from __future__ import annotations

import json
from typing import Any, ClassVar

import httpx

from app.providers.base import (
    GenerationKind,
    GenerationRequest,
    InputAsset,
    ProviderResult,
    ProviderResultAsset,
    ProviderStatus,
)
from app.providers.exceptions import (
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
from app.providers.ucloud_models import ModelEntry, merge_defaults_into_params

# minimax base_resp.status_code 值：worker 会对 UPSTREAM_UNAVAILABLE 退避重试，
# 其余业务错误一律 INVALID_REQUEST（不重试）。1000=未知错误/1001=超时/
# 1002=触发限流/1039=触发TPM限流（doc 官方错误码表），均为瞬时性质。
_MINIMAX_RETRYABLE = {1000, 1001, 1002, 1039}
_FORMAT_MIME = {"mp3": "audio/mpeg", "wav": "audio/wav", "flac": "audio/flac"}


def _coerce_emo_control_method(raw: Any) -> int:
    try:
        method = int(float(raw or 0))
    except (TypeError, ValueError):
        return 0
    return method if method in (0, 1, 2, 3) else 0


def sniff_audio_mime(content: bytes, header_ct: str) -> str:
    """通过文件签名识别音频，缺少签名时再使用上游返回的类型。"""
    if content[:4] == b"RIFF":
        return "audio/wav"
    if content[:3] == b"ID3" or content[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"):
        return "audio/mpeg"
    if content[:4] == b"fLaC":
        return "audio/flac"
    return (header_ct or "audio/wav").split(";")[0].strip() or "audio/wav"


def _audio_upload_filename(base: str, content: bytes, declared_mime: str | None) -> str:
    """推理接口通过文件扩展名判断格式，仅支持 WAV 和 MP3。"""
    mime = sniff_audio_mime(content, declared_mime or "")
    ext = ".mp3" if mime == "audio/mpeg" else ".wav"
    return base + ext


class UCloudSpeechProvider(UCloudGatewayProvider):
    name: ClassVar[str] = "ucloud_speech"
    supports: ClassVar[set[GenerationKind]] = {"text_to_speech"}
    is_async: ClassVar[bool] = False
    default_timeout: ClassVar[float] = 180.0

    def __init__(
        self,
        entry: ModelEntry,
        *,
        api_key: str,
        base_url: str,
        timeout: float | None = None,
        proxy: str = "",
    ) -> None:
        # 参数顺序与基类不同（entry 在前）是本类的既有签名，调用方按位置传
        # entry —— 这里只复用基类的字段赋值，不改签名。
        super().__init__(api_key, base_url, entry, proxy=proxy, timeout=timeout)
        # 三种上游端点风格里有两种发 JSON；multipart 分支（IndexTTS 克隆）另行组头。
        self._json_headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }

    async def _post_json(self, path: str, body: dict[str, Any]) -> httpx.Response:
        url = f"{self._base_url}{path}"
        async with httpx.AsyncClient(**self._client_kwargs()) as http:
            return await http.post(url, headers=self._json_headers, json=body)

    async def generate(self, request: GenerationRequest) -> ProviderResult:
        request = self._validate_prompt_lengths(request)
        req = merge_defaults_into_params(request, self._entry)
        cfg = self._entry.tts_config
        assert cfg is not None
        style = cfg.endpoint_style
        try:
            if style == "speech_binary" and str(req.params.get("voice_mode") or "") == "clone":
                return await self._infer_multipart(req)
            assert cfg.tts_body_builder is not None
            body = cfg.tts_body_builder(req, self._entry)
            path = "/v1/t2a_v2" if style == "t2a_v2" else "/v1/audio/speech"
            resp = await self._post_json(path, body)
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc
        # raise_for_ucloud_status 没有「成功」返回路径——它对任何未显式处理的
        # status（含 200）都会落到兜底分支抛 INTERNAL，必须只在非 200 时调用
        # （对齐 ucloud_image.py 的 `if resp.status_code != 200:` 守卫）。
        if resp.status_code != 200:
            raise_for_ucloud_status(resp)
        headers = extract_modelverse_trace_headers(resp.headers)
        if style == "speech_json":
            return self._parse_speech_json(resp, headers)
        if style == "t2a_v2":
            return self._parse_t2a_v2(resp, req, headers)
        return self._binary_result(resp.content, resp.headers.get("content-type", ""), headers)

    def _parse_speech_json(self, resp: httpx.Response, headers: dict[str, str]) -> ProviderResult:
        data = resp.json()
        # 成功响应可能完全没有 code/message 键（实证 spec §5.1 #1a）——只有
        # code 有真值才判定业务失败，不能按「键存在」判断。
        code = data.get("code")
        if code:
            # **未实证** qwen 业务码语义（doc 未给出错误码表），保守全部按
            # INVALID_REQUEST 处理、不重试——避免把可能不可重试的错误当瞬时失败
            # 反复打给上游（worker 只对 UPSTREAM_UNAVAILABLE 退避重试）。
            message = str(data.get("message") or code)
            raise ProviderError(INVALID_REQUEST, message, raw=data, response_headers=headers)
        url = ((data.get("output") or {}).get("audio") or {}).get("url")
        if not url:
            raise ProviderError(
                INTERNAL, "missing output.audio.url in response", raw=data, response_headers=headers
            )
        asset = ProviderResultAsset(
            bytes_or_url=str(url),
            mime_type="audio/wav",
            width=None,
            height=None,
            duration_seconds=None,
        )
        return ProviderResult(assets=[asset], raw_response=data, response_headers=headers)

    def _parse_t2a_v2(
        self, resp: httpx.Response, req: GenerationRequest, headers: dict[str, str]
    ) -> ProviderResult:
        data = resp.json()
        base_resp = data.get("base_resp") or {}
        status_code = int(base_resp.get("status_code") or 0)
        if status_code != 0:
            message = str(base_resp.get("status_msg") or f"status_code={status_code}")
            error_code = (
                UPSTREAM_UNAVAILABLE if status_code in _MINIMAX_RETRYABLE else INVALID_REQUEST
            )
            raise ProviderError(error_code, message, raw=data, response_headers=headers)
        audio_value = (data.get("data") or {}).get("audio")
        if not audio_value:
            raise ProviderError(
                INTERNAL, "missing data.audio in response", raw=data, response_headers=headers
            )
        audio_str = str(audio_value)
        bytes_or_url: bytes | str
        if audio_str.startswith("http"):
            bytes_or_url = audio_str
        else:
            try:
                bytes_or_url = bytes.fromhex(audio_str)
            except ValueError as exc:
                raise ProviderError(
                    INTERNAL,
                    f"invalid hex audio payload: {exc}",
                    raw=data,
                    response_headers=headers,
                ) from exc
        fmt = str(req.params.get("format") or "mp3")
        mime = _FORMAT_MIME.get(fmt, "audio/mpeg")
        extra_info = data.get("extra_info") or {}
        audio_length = extra_info.get("audio_length")
        duration = float(audio_length) / 1000 if audio_length is not None else None
        asset = ProviderResultAsset(
            bytes_or_url=bytes_or_url,
            mime_type=mime,
            width=None,
            height=None,
            duration_seconds=duration,
        )
        return ProviderResult(assets=[asset], raw_response=data, response_headers=headers)

    def _binary_result(
        self, content: bytes, header_ct: str, headers: dict[str, str]
    ) -> ProviderResult:
        # 成功响应的 Content-Type 已实证不可信；错误响应也按 body 形态兜底识别，
        # 避免上游把 JSON error 顶着 audio/mpeg 头返回时被误持久化成音频。
        if "json" in header_ct.lower() or content.lstrip().startswith((b"{", b"[")):
            try:
                data = json.loads(content.decode("utf-8"))
            except (ValueError, UnicodeDecodeError) as exc:
                raise ProviderError(
                    INTERNAL, f"failed to parse error response: {exc}", response_headers=headers
                ) from exc
            err = data.get("error") if isinstance(data, dict) else None
            message = ""
            if isinstance(err, dict):
                message = str(err.get("message") or "")
            raise ProviderError(
                INVALID_REQUEST,
                message or "invalid request",
                raw=data if isinstance(data, dict) else None,
                response_headers=headers,
            )
        mime = sniff_audio_mime(content, header_ct)
        asset = ProviderResultAsset(
            bytes_or_url=content, mime_type=mime, width=None, height=None, duration_seconds=None
        )
        return ProviderResult(assets=[asset], raw_response={}, response_headers=headers)

    async def _audio_bytes(self, asset: InputAsset) -> bytes:
        if asset.raw_bytes:
            return asset.raw_bytes
        if not asset.presigned_url:
            raise ProviderError(
                INTERNAL, f"input_asset {asset.asset_id} missing raw_bytes and presigned_url"
            )
        try:
            async with httpx.AsyncClient(**self._client_kwargs()) as http:
                resp = await http.get(asset.presigned_url)
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc
        if resp.status_code != 200:
            raise_for_ucloud_status(resp)
        return resp.content

    async def _infer_multipart(self, req: GenerationRequest) -> ProviderResult:
        cfg = self._entry.tts_config
        assert cfg is not None and cfg.infer_payload_builder is not None
        # 输入音频顺序契约（设计契约 §3）：[speaker, emo?]，两者都仅
        # clone 模式存在，此处已确认 voice_mode=clone 所以第一个音频即 speaker。
        audio_assets = [a for a in req.input_assets if (a.mime_type or "").startswith("audio/")]
        if not audio_assets:
            raise ProviderError(INVALID_REQUEST, "voice clone requires a speaker reference audio")
        speaker = audio_assets[0]
        use_emo_audio = _coerce_emo_control_method(req.params.get("emo_control_method")) == 1
        emo = audio_assets[1] if use_emo_audio and len(audio_assets) > 1 else None

        speaker_bytes = await self._audio_bytes(speaker)
        files: dict[str, tuple[str, bytes, str]] = {
            "spk_audio_file": (
                _audio_upload_filename("speaker", speaker_bytes, speaker.mime_type),
                speaker_bytes,
                speaker.mime_type or "audio/wav",
            ),
        }
        if emo is not None:
            emo_bytes = await self._audio_bytes(emo)
            files["emo_audio_file"] = (
                _audio_upload_filename("emo", emo_bytes, emo.mime_type),
                emo_bytes,
                emo.mime_type or "audio/wav",
            )

        payload = cfg.infer_payload_builder(req, self._entry)
        data = {
            "model": self._entry.backend_model_id,
            "payload": json.dumps(payload, ensure_ascii=False),
        }
        url = f"{self._base_url}/v1/audio/infer"
        try:
            async with httpx.AsyncClient(**self._client_kwargs()) as http:
                resp = await http.post(
                    url,
                    headers={"Authorization": f"Bearer {self._api_key}"},
                    files=files,
                    data=data,
                )
        except UPSTREAM_NETWORK_EXCEPTIONS as exc:
            raise upstream_network_error(exc) from exc
        if resp.status_code != 200:
            raise_for_ucloud_status(resp)
        headers = extract_modelverse_trace_headers(resp.headers)
        return self._binary_result(resp.content, resp.headers.get("content-type", ""), headers)

    async def fetch_status(self, _external_id: str) -> ProviderStatus:
        raise NotImplementedError("UCloudSpeechProvider is sync; fetch_status not used")

    async def cancel(self, _external_id: str) -> None:
        raise NotImplementedError("UCloudSpeechProvider is sync; cancel not used")
