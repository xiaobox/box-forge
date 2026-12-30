"""无需 UCloud 或真实上游，覆盖独立网关的配置、目录、权限与请求。"""

from __future__ import annotations

import base64
import json
import uuid
from unittest.mock import AsyncMock, patch

import httpx
import pytest
import respx
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.api.v1.admin.model_policies import _enabled_catalog
from app.canvas.model_catalog import build_catalog
from app.models import User
from app.observability.events import InMemoryEventBus
from app.providers.base import GenerationKind, GenerationRequest, ProviderResult
from app.providers.exceptions import INTERNAL, RATE_LIMITED, ProviderError
from app.providers.factory import build_provider_registry
from app.schemas.meta import ModelInfoOut
from app.services.generation_service import GenerationService
from app.services.model_visibility import build_enabled_models
from app.services.team_model_policy_service import apply_policy
from app.settings import Settings
from app.workers.jobs import run_generation

# 一张 1x1 透明 PNG，最小合法字节序列
_PNG_1X1 = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\rIDATx\x9cc\x00\x01"
    b"\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)
BASE = "http://gateway.example.org/custom/v1"
TEXT = "openai/text/org/chat:1"
IMAGE = "openai/image/gpt-image-2"


@pytest.fixture(autouse=True)
def gateway_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for key, value in {
        "DATABASE_URL": "postgresql+asyncpg://u:p@h:5432/d",
        "REDIS_URL": "redis://h:6379/0",
        "JWT_SECRET": "test-secret-32chars-min-aaaaaaaa",
        "OPENAI_BASE_URL": BASE + "/",
        "OPENAI_TEXT_MODELS": " org/chat:1 , ,org/chat:1 ",
        "OPENAI_IMAGE_MODELS": "gpt-image-2",
        "OPENAI_API_KEY": "",
        "UCLOUD_API_KEY": "",
    }.items():
        monkeypatch.setenv(f"BOX_FORGE_{key}", value)


def test_registry_catalog_policy_and_canvas_agree() -> None:
    settings = Settings()
    assert not settings.ucloud_enabled
    registry = build_provider_registry(settings)
    catalog = build_enabled_models(settings)
    assert {m.model_id for m in registry.list_models()} == {TEXT, IMAGE}
    assert catalog == _enabled_catalog(settings)
    assert [ModelInfoOut.model_validate(m).model_id for m in catalog] == [TEXT, IMAGE]
    assert catalog[1]["max_output_images"] == 1
    assert BASE not in json.dumps(catalog)
    visible = apply_policy(catalog, default_new_models={}, disabled_model_ids=[TEXT])
    assert [m["model_id"] for m in visible] == [IMAGE]
    canvas = build_catalog(catalog, {TEXT, IMAGE})
    assert canvas.text[0].model_id == TEXT
    assert not canvas.text[0].vision and not canvas.text[0].video
    assert canvas.image[0].t2i == IMAGE and canvas.image[0].edit is None


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("BASE_URL", ""),
        ("BASE_URL", "file:///v1"),
        ("BASE_URL", "https://user@example.org/v1"),
        ("BASE_URL", "https://example.org/v1?token=secret"),
        ("TEXT_MODELS", "too long"),
        ("TEXT_MODELS", "bad?id"),
        ("IMAGE_MODELS", "x" * 52),
    ],
)
def test_invalid_configuration_fails_before_startup(
    monkeypatch: pytest.MonkeyPatch, name: str, value: str
) -> None:
    monkeypatch.setenv(f"BOX_FORGE_OPENAI_{name}", value)
    with pytest.raises(ValueError, match="openai_"):
        Settings()


def test_model_list_required_even_with_key_and_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BOX_FORGE_OPENAI_TEXT_MODELS", "")
    monkeypatch.setenv("BOX_FORGE_OPENAI_IMAGE_MODELS", "")
    monkeypatch.setenv("BOX_FORGE_OPENAI_API_KEY", "gateway-key")
    assert not build_enabled_models(Settings())
    assert not build_provider_registry(Settings()).list_models()


@respx.mock
async def test_text_uses_own_key_and_path_alongside_ucloud(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BOX_FORGE_UCLOUD_API_KEY", "ucloud-only")
    monkeypatch.setenv("BOX_FORGE_OPENAI_API_KEY", "gateway-only")
    settings = Settings()
    registry = build_provider_registry(settings)
    assert registry.resolve("gpt-image-2") is not registry.resolve(IMAGE)
    assert "gateway-only" not in repr(settings) + json.dumps(build_enabled_models(settings))
    route = respx.post(f"{BASE}/chat/completions").respond(
        json={"choices": [{"message": {"content": "  早安  "}, "finish_reason": "stop"}]}
    )
    result = await registry.resolve(TEXT).generate(
        GenerationRequest("id", "text_generation", TEXT, " 问好 ", {})
    )
    assert isinstance(result, ProviderResult)
    assert result.assets[0].bytes_or_url == "早安".encode()
    request = route.calls.last.request
    assert request.headers["authorization"] == "Bearer gateway-only"
    body = json.loads(request.content)
    assert body["model"] == "org/chat:1"
    assert body["messages"][-1] == {"role": "user", "content": "问好"}


@respx.mock
async def test_anonymous_image_uses_inline_bytes_and_no_ucloud_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("BOX_FORGE_UCLOUD_API_KEY", "ucloud-only")
    image = build_provider_registry(Settings()).resolve(IMAGE)
    encoded = base64.b64encode(_PNG_1X1).decode()
    route = respx.post(f"{BASE}/images/generations").respond(json={"data": [{"b64_json": encoded}]})
    result = await image.generate(GenerationRequest("id", "text_to_image", IMAGE, "box", {"n": 1}))
    request = route.calls.last.request
    assert "authorization" not in request.headers
    assert json.loads(request.content) == {"model": "gpt-image-2", "prompt": "box", "n": 1}
    assert isinstance(result, ProviderResult)
    assert result.assets[0].bytes_or_url == _PNG_1X1
    assert result.assets[0].mime_type == "image/png"
    assert encoded not in repr(result.raw_response)


@pytest.mark.parametrize("item", [{"url": "http://localhost/private"}, {"b64_json": "invalid!"}])
@respx.mock
async def test_untrusted_image_urls_and_bad_data_never_reach_storage(item: dict[str, str]) -> None:
    respx.post(f"{BASE}/images/generations").respond(json={"data": [item]})
    provider = build_provider_registry(Settings()).resolve(IMAGE)
    with pytest.raises(ProviderError) as exc:
        await provider.generate(GenerationRequest("id", "text_to_image", IMAGE, "box", {}))
    assert exc.value.error_code == INTERNAL


@respx.mock
async def test_failure_does_not_leak_echoed_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BOX_FORGE_OPENAI_API_KEY", "gateway-only")
    respx.post(f"{BASE}/chat/completions").respond(
        429, json={"error": {"message": "Too many requests for gateway-only"}}
    )
    provider = build_provider_registry(Settings()).resolve(TEXT)
    with pytest.raises(ProviderError) as exc:
        await provider.generate(GenerationRequest("id", "text_generation", TEXT, "box", {}))
    assert exc.value.error_code == RATE_LIMITED
    assert "gateway-only" not in str(exc.value) + repr(exc.value.raw)


@pytest.mark.parametrize("params", [{"n": 2}, {"model": "unconfigured"}, {"video_list": [{}]}])
async def test_unsupported_options_rejected_before_creation(params: dict[str, object]) -> None:
    settings = Settings()
    service = GenerationService(AsyncMock(), settings, build_provider_registry(settings))
    with pytest.raises(ValueError):
        await service.prepare_generation(
            owner_id=uuid.uuid4(),
            kind="text_to_image",
            model_id=IMAGE,
            prompt="box",
            params=params,
            enforce_in_flight=False,
        )


@respx.mock
async def test_proxy_and_network_error(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(
        "BOX_FORGE_OPENAI_PROXY", "http://account:proxy-password@gateway.example.org:8080"
    )
    settings = Settings()
    assert "proxy-password" not in repr(settings)
    respx.post(f"{BASE}/chat/completions").mock(side_effect=httpx.ConnectError("proxy-password"))
    provider = build_provider_registry(settings).resolve(TEXT)
    with pytest.raises(ProviderError) as exc:
        await provider.generate(GenerationRequest("id", "text_generation", TEXT, "box", {}))
    assert exc.value.error_code == "upstream_unavailable"
    assert "proxy-password" not in str(exc.value)


@pytest.mark.parametrize(("kind", "mid"), [("text_generation", TEXT), ("text_to_image", IMAGE)])
@respx.mock
async def test_model_permission_preflight_and_worker(
    db_session: AsyncSession,
    current_user: User,
    kind: GenerationKind,
    mid: str,
) -> None:
    settings = Settings()
    service = GenerationService(db_session, settings, build_provider_registry(settings))
    with pytest.raises(PermissionError):
        await service.prepare_generation(
            owner_id=current_user.id,
            kind=kind,
            model_id=mid,
            prompt="box",
            params={},
            actor_role="member",
        )
    with pytest.raises(ValueError, match="文本输入"):
        await service.prepare_generation(
            owner_id=current_user.id,
            kind=kind,
            model_id=mid,
            prompt="box",
            params={},
            input_asset_ids=[uuid.uuid4()],
        )
    row = await service.create_generation(
        owner_id=current_user.id,
        kind=kind,
        model_id=mid,
        prompt="  box  ",
        params={},
        actor_role="system_admin",
    )
    assert (row.kind, row.model_id, row.prompt, row.status) == (kind, mid, "box", "queued")
    if mid == TEXT:
        respx.post(f"{BASE}/chat/completions").respond(
            json={"choices": [{"message": {"content": "done"}}]}
        )
    else:
        respx.post(f"{BASE}/images/generations").respond(
            json={"data": [{"b64_json": base64.b64encode(_PNG_1X1).decode()}]}
        )
    ctx = {
        "session_factory": async_sessionmaker(bind=db_session.bind, expire_on_commit=False),
        "registry": build_provider_registry(Settings()),
        "storage": AsyncMock(),
        "event_bus": InMemoryEventBus(),
    }
    result = await run_generation(ctx, str(row.id))
    assert result["status"] == "succeeded"
    await db_session.refresh(row)
    assert len(row.output_asset_ids) == 1


async def test_preflight_calls_provider_validation_before_writing() -> None:
    from app.providers.mock import MockProvider
    from app.providers.registry import ProviderRegistry

    provider = MockProvider()
    registry = ProviderRegistry()
    registry.register("explicit/image", provider)
    service = GenerationService(AsyncMock(), Settings(), registry)
    with patch.object(provider, "validate_options", side_effect=ValueError("invalid option")):
        with pytest.raises(ValueError, match="invalid option"):
            await service.prepare_generation(
                owner_id=uuid.uuid4(),
                kind="text_to_image",
                model_id="explicit/image",
                prompt="box",
                params={},
                enforce_in_flight=False,
            )
