"""MockTextProvider：dev 期用的模拟文本模型（画布第 3 批 D23）。不调用任何上游：返回一段固定文字；
提示词里含 MOCK_TEXT_FAIL_MARK 时按「请求无效」失败，用来零额度验证画布的依赖链与失败只停下游。"""

from __future__ import annotations

from typing import ClassVar

from app.providers.base import (
    BaseProvider,
    GenerationKind,
    GenerationRequest,
    ProviderResult,
    ProviderResultAsset,
    ProviderStatus,
)
from app.providers.chat_completions import TEXT_MIME_TYPE
from app.providers.exceptions import INVALID_REQUEST, ProviderError

MOCK_TEXT_FAIL_MARK = "[模拟失败]"


class MockTextProvider(BaseProvider):
    name: ClassVar[str] = "mock_text"
    supports: ClassVar[set[GenerationKind]] = {"text_generation"}
    is_async: ClassVar[bool] = False

    async def generate(self, request: GenerationRequest) -> ProviderResult:
        if MOCK_TEXT_FAIL_MARK in request.prompt:
            raise ProviderError(INVALID_REQUEST, "mock text failure requested")
        text = f"（模拟文本）{request.prompt.strip()[:200]}"
        return ProviderResult(
            assets=[
                ProviderResultAsset(
                    bytes_or_url=text.encode("utf-8"),
                    mime_type=TEXT_MIME_TYPE,
                    width=None,
                    height=None,
                    duration_seconds=None,
                    extra_metadata={"finish_reason": "stop", "truncated": False, "usage": {}},
                )
            ],
            raw_response={"mock": True},
        )

    async def fetch_status(self, external_id: str) -> ProviderStatus:
        raise NotImplementedError("MockTextProvider is sync-only")

    async def cancel(self, external_id: str) -> None:
        raise NotImplementedError("MockTextProvider is sync-only")
