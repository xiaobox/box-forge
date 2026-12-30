"""MockProvider：dev 期用，生成本地盒子插画，无需上游服务。"""

from __future__ import annotations

import asyncio
from asyncio import to_thread
from typing import ClassVar

from app.providers.base import (
    BaseProvider,
    GenerationKind,
    GenerationRequest,
    ProviderResult,
    ProviderResultAsset,
    ProviderStatus,
)
from app.providers.mock_art import SIZE, demo_png

_MAX_DELAY_SECONDS = 1.0


class MockProvider(BaseProvider):
    name: ClassVar[str] = "mock"
    supports: ClassVar[set[GenerationKind]] = {"text_to_image"}
    is_async: ClassVar[bool] = False

    async def generate(self, request: GenerationRequest) -> ProviderResult:
        n = int(request.params.get("n", 1))
        delay = min(float(request.params.get("delay_seconds", 0.05)), _MAX_DELAY_SECONDS)
        if delay > 0:
            await asyncio.sleep(delay)
        return ProviderResult(
            assets=[
                ProviderResultAsset(
                    bytes_or_url=await to_thread(demo_png, i),
                    mime_type="image/png",
                    width=SIZE,
                    height=SIZE,
                    duration_seconds=None,
                )
                for i in range(n)
            ],
            raw_response={"mock": True, "n": n, "prompt_len": len(request.prompt)},
        )

    async def fetch_status(self, external_id: str) -> ProviderStatus:
        raise NotImplementedError("MockProvider is sync-only")

    async def cancel(self, external_id: str) -> None:
        raise NotImplementedError("MockProvider is sync-only")
