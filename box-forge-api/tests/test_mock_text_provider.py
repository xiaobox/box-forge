"""开发用模拟文本模型（D23）：返回固定文字；提示词含「[模拟失败]」时失败。默认不注册。"""

from __future__ import annotations

from typing import Any

import pytest

from app.providers.base import GenerationRequest
from app.providers.exceptions import INVALID_REQUEST, ProviderError
from app.providers.factory import build_provider_registry
from app.providers.mock_text import MOCK_TEXT_FAIL_MARK, MockTextProvider
from app.services.model_visibility import build_enabled_models
from app.settings import Settings
from tests.conftest import _set_test_env


def _req(prompt: str) -> GenerationRequest:
    return GenerationRequest(
        generation_id="g", kind="text_generation", model_id="mock/text", prompt=prompt, params={}
    )


@pytest.mark.asyncio
async def test_returns_text_asset() -> None:
    result = await MockTextProvider().generate(_req("写一句口播"))
    asset = result.assets[0]
    assert asset.mime_type.startswith("text/markdown")
    assert "写一句口播" in bytes(asset.bytes_or_url).decode("utf-8")


@pytest.mark.asyncio
async def test_fail_mark_fails_the_generation() -> None:
    with pytest.raises(ProviderError) as exc:
        await MockTextProvider().generate(_req(f"写一句 {MOCK_TEXT_FAIL_MARK}"))
    assert exc.value.error_code == INVALID_REQUEST


def test_off_by_default(monkeypatch: Any) -> None:
    """不设开关时默认关；不读 .env，免得本机文件里的开关干扰。"""
    monkeypatch.delenv("BOX_FORGE_MOCK_TEXT_PROVIDER_ENABLED", raising=False)
    _set_test_env(monkeypatch)
    assert Settings(_env_file=None).mock_text_provider_enabled is False


def test_registered_and_visible_only_when_enabled(monkeypatch: Any) -> None:
    _set_test_env(monkeypatch)
    monkeypatch.setenv("BOX_FORGE_MOCK_TEXT_PROVIDER_ENABLED", "false")
    off = Settings()
    assert "mock/text" not in {m["model_id"] for m in build_enabled_models(off)}
    with pytest.raises(KeyError):
        build_provider_registry(off).model_kind("mock/text")
    monkeypatch.setenv("BOX_FORGE_MOCK_TEXT_PROVIDER_ENABLED", "true")
    on = Settings()
    info = {m["model_id"]: m for m in build_enabled_models(on)}["mock/text"]
    assert (
        info["kind"],
        info["capability"],
        info["provider_name"],
        info["image_input_slots"],
        info["prompt_max_length"],
    ) == ("text_generation", "text", MockTextProvider.name, [], 4000)
    assert build_provider_registry(on).model_kind("mock/text") == "text_generation"
