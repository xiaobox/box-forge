"""发现页不得因配置了某个生成网关就自动把素材和查询发送到该网关。"""

import httpx
import pytest
from pydantic import SecretStr, ValidationError

from app.services.auto_tag_service import chat_completion
from app.services.embed_service import embed_query
from app.services.search_service import rerank
from app.settings import Settings
from app.workers.jobs.auto_tag import auto_tag_asset


@pytest.mark.asyncio
async def test_unconfigured_discovery_stays_local(settings: Settings, monkeypatch, respx_mock):
    monkeypatch.setenv("BOX_FORGE_OPENAI_BASE_URL", "https://images.example.com/v1")
    monkeypatch.setenv("BOX_FORGE_OPENAI_IMAGE_MODELS", "demo")
    current = Settings()
    assert not current.discovery_enabled
    assert await auto_tag_asset({}, "unused") == {"status": "disabled"}
    assert await rerank(current, query="private", docs=["draft"]) is None
    assert not respx_mock.calls


def test_discovery_provider_requires_an_explicit_endpoint(settings: Settings, monkeypatch):
    monkeypatch.setenv("BOX_FORGE_DISCOVERY_PROVIDER", "openai")
    with pytest.raises(ValidationError, match="openai_base_url"):
        Settings()


@pytest.mark.asyncio
@pytest.mark.parametrize("token", ["", "test-key"])
async def test_explicit_openai_discovery_isolated_from_ucloud(
    settings: Settings, monkeypatch, respx_mock, token: str
):
    base = "https://gateway.example.org/routing/v1"
    monkeypatch.setenv("BOX_FORGE_OPENAI_BASE_URL", base + "/")
    monkeypatch.setenv("BOX_FORGE_DISCOVERY_PROVIDER", "openai")
    monkeypatch.setenv("BOX_FORGE_OPENAI_API_KEY", token)
    current = Settings()
    current.ucloud_api_key = SecretStr("different-provider")
    assert current.discovery_enabled
    respx_mock.post(base + "/chat/completions").respond(
        json={"choices": [{"message": {"content": "ok"}}]}
    )
    respx_mock.post(base + "/embeddings").respond(json={"data": [{"index": 0, "embedding": [1]}]})
    respx_mock.post(base + "/rerank").mock(
        return_value=httpx.Response(200, json={"results": [{"index": 0, "relevance_score": 1}]})
    )

    assert await chat_completion(current, model="test", messages=[]) == "ok"
    assert await embed_query(current, "test") == [1]
    assert await rerank(current, query="test", docs=["item"]) == [1]
    assert len(respx_mock.calls) == 3
    for call in respx_mock.calls:
        assert call.request.headers.get("Authorization") == (f"Bearer {token}" if token else None)
