"""MockProvider 测试。"""

from __future__ import annotations

from io import BytesIO
from types import SimpleNamespace

import pytest
from PIL import Image

from app.providers import mock
from app.providers.base import GenerationRequest, ProviderResult
from app.providers.mock import MockProvider


def _request(n: int = 1, delay: float = 0.0) -> GenerationRequest:
    return GenerationRequest(
        generation_id="g-1",
        kind="text_to_image",
        model_id="mock/image",
        prompt="hello",
        params={"n": n, "delay_seconds": delay},
        input_assets=[],
    )


@pytest.mark.asyncio
async def test_generate_returns_n_assets() -> None:
    p = MockProvider()
    result = await p.generate(_request(n=3))

    assert isinstance(result, ProviderResult)
    assert len(result.assets) == 3
    for a in result.assets:
        assert a.mime_type == "image/png"
        assert isinstance(a.bytes_or_url, bytes)
        assert a.bytes_or_url.startswith(b"\x89PNG")
        with Image.open(BytesIO(a.bytes_or_url)) as image:
            assert image.size == (a.width, a.height)
            assert image.width >= 512 and image.height >= 512
            assert image.mode == "RGB"
            red = image.getchannel("R").histogram()
            assert any(red[:64]) and any(red[200:])
    assert len({a.bytes_or_url for a in result.assets}) == 3


@pytest.mark.asyncio
async def test_generate_default_n_is_1() -> None:
    p = MockProvider()
    request = GenerationRequest(
        generation_id="g-1",
        kind="text_to_image",
        model_id="mock/image",
        prompt="x",
        params={},
        input_assets=[],
    )
    result = await p.generate(request)
    assert len(result.assets) == 1


@pytest.mark.asyncio
async def test_generate_caps_delay_at_1_second(monkeypatch: pytest.MonkeyPatch) -> None:
    """delay_seconds 是测试用 hint，但要被封顶在 _MAX_DELAY_SECONDS。

    原来靠真 sleep 再断言 `elapsed < 1.5` —— 既慢 1 秒，断言又松（封顶改成 1.4
    也照过）。改为拦下 sleep 记录实参：精确断言封顶值，且不再真等。
    """
    slept: list[float] = []

    async def _record_sleep(seconds: float) -> None:
        slept.append(seconds)

    monkeypatch.setattr(mock, "asyncio", SimpleNamespace(sleep=_record_sleep))

    p = MockProvider()
    await p.generate(_request(n=1, delay=10.0))  # 试图 sleep 10s

    assert slept == [mock._MAX_DELAY_SECONDS]


@pytest.mark.asyncio
async def test_fetch_status_raises_not_implemented() -> None:
    p = MockProvider()
    with pytest.raises(NotImplementedError):
        await p.fetch_status("anything")


@pytest.mark.asyncio
async def test_cancel_raises_not_implemented() -> None:
    p = MockProvider()
    with pytest.raises(NotImplementedError):
        await p.cancel("anything")


def test_supports_text_to_image_only() -> None:
    p = MockProvider()
    assert p.supports == {"text_to_image"}
    assert p.name == "mock"
    assert p.is_async is False
