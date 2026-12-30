"""MockVideoProvider：dev 期异步 provider 模拟，elapsed-time 决定状态。"""

from __future__ import annotations

import asyncio
import time
from typing import ClassVar

from app.providers.base import (
    BaseProvider,
    GenerationKind,
    GenerationRequest,
    ProviderResult,
    ProviderResultAsset,
    ProviderStatus,
    ProviderTask,
)
from app.providers.mock_art import DURATION, SIZE, demo_video

_SIMULATED_DURATION_SECONDS = float(DURATION)
_EXTERNAL_ID_PREFIX = "mock-vid-"


class MockVideoProvider(BaseProvider):
    name: ClassVar[str] = "mock_video"
    supports: ClassVar[set[GenerationKind]] = {"text_to_video"}
    is_async: ClassVar[bool] = True

    async def generate(self, request: GenerationRequest) -> ProviderTask:
        ts = int(time.time())
        return ProviderTask(
            external_id=f"{_EXTERNAL_ID_PREFIX}{ts}",
            raw_response={"mock": True, "started_at_unix": ts},
        )

    async def fetch_status(self, external_id: str) -> ProviderStatus:
        if not external_id.startswith(_EXTERNAL_ID_PREFIX):
            raise ValueError(f"invalid external_id: {external_id}")
        try:
            started = int(external_id[len(_EXTERNAL_ID_PREFIX) :])
        except ValueError as exc:
            raise ValueError(f"invalid external_id: {external_id}") from exc

        elapsed = time.time() - started
        if elapsed < _SIMULATED_DURATION_SECONDS:
            return ProviderStatus(
                state="running",
                progress=elapsed / _SIMULATED_DURATION_SECONDS,
                result=None,
                error_code=None,
                error_message=None,
            )

        return ProviderStatus(
            state="succeeded",
            progress=1.0,
            result=ProviderResult(
                assets=[
                    ProviderResultAsset(
                        bytes_or_url=await asyncio.to_thread(demo_video),
                        mime_type="video/mp4",
                        width=SIZE,
                        height=SIZE,
                        duration_seconds=_SIMULATED_DURATION_SECONDS,
                    )
                ],
                raw_response={"mock": True, "elapsed": elapsed},
            ),
            error_code=None,
            error_message=None,
        )

    async def cancel(self, external_id: str) -> None:
        raise NotImplementedError("MockVideoProvider does not support cancel")
