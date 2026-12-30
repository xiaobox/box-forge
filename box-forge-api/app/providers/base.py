"""Provider 抽象基类与数据契约。设计稿 §9。"""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, ClassVar, Literal

GenerationKind = Literal[
    "text_to_image",
    "text_to_video",
    "image_to_video",
    "digital_human",
    "text_to_speech",
    "text_generation",
]


@dataclass
class InputAsset:
    asset_id: str
    presigned_url: str  # worker 生成临时 URL 给上游（视频 i2v 专用，公网可达 URL）
    mime_type: str
    # base64 data URL，形如 "data:image/png;base64,...".
    # t2i edit / image-edit 系上游一律走 inline——上游不需要回拉 URL，公网可达性脱钩；
    # 同时实测 Qwen-Image-Edit / step1x / Seedream / Flux 全部接受。
    data_url: str = ""
    raw_bytes: bytes = b""  # gpt-image multipart / Gemini inline_data 用，避免重复下载


@dataclass
class GenerationRequest:
    generation_id: str  # 我们的内部 ID，用于日志关联
    kind: GenerationKind
    model_id: str
    prompt: str
    params: dict[str, Any]  # 模型特定参数，Provider 自行解释
    input_assets: list[InputAsset] = field(default_factory=list)


@dataclass
class ProviderResultAsset:
    bytes_or_url: bytes | str  # 部分 API 直接返回 bytes，部分返回临时 URL
    mime_type: str
    width: int | None
    height: int | None
    duration_seconds: float | None
    # 随产物写进 assets.extra_metadata 的 provider 侧信息（文本生成的 finish_reason / usage）。
    extra_metadata: dict[str, Any] | None = None


@dataclass
class ProviderResult:
    """完成态（同步成功）。"""

    assets: list[ProviderResultAsset]
    raw_response: dict[str, Any]
    response_headers: dict[str, str] | None = None  # trace headers (X-Modelverse-*, X-Dsa-*)


@dataclass
class ProviderTask:
    """异步态（任务已提交，尚未完成）——Phase 2 暂不用，Phase 3 视频引入。"""

    external_id: str
    raw_response: dict[str, Any]


@dataclass
class ProviderStatus:
    state: Literal["running", "succeeded", "failed"]
    progress: float | None  # 0.0 - 1.0
    result: ProviderResult | None
    error_code: str | None
    error_message: str | None
    # 异步轮询终态也要保留供应商诊断信息。过去只有 ProviderError / 成功 Result
    # 能携带这些字段，HTTP 200 + 业务 failed 会在 worker 层丢掉 trace/raw/status。
    raw_response: dict[str, Any] | None = None
    response_headers: dict[str, str] | None = None
    http_status: int | None = None


class BaseProvider(ABC):
    name: ClassVar[str]
    supports: ClassVar[set[GenerationKind]]
    is_async: ClassVar[bool]  # 同步出图 = False，视频 = True

    def validate_options(self, params: Mapping[str, object], *, has_inputs: bool) -> None:
        """可选的模型专属预检。建任务前同步调用，不做网络请求，参数不合法抛 ValueError。"""
        return None

    @abstractmethod
    async def generate(self, request: GenerationRequest) -> ProviderResult | ProviderTask:
        """同步模型直接返回 Result，异步返回 Task。"""

    @abstractmethod
    async def fetch_status(self, external_id: str) -> ProviderStatus:
        """异步模型用——查询任务状态。同步 Provider 可直接 raise NotImplementedError。"""

    @abstractmethod
    async def cancel(self, external_id: str) -> None:
        """取消异步任务。同步 Provider 可直接 raise NotImplementedError。"""
