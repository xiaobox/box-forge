from __future__ import annotations

from pathlib import Path

import pytest
import yaml


def test_web_assets_build_gets_same_frontend_version_args_as_web() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    compose = yaml.safe_load((repo_root / "docker-compose.prod-cloud.yml").read_text())

    services = compose["services"]
    web_assets_args = services["web-assets"]["build"]["args"]
    web_args = services["web"]["build"]["args"]

    assert web_assets_args["VITE_APP_VERSION"] == web_args["VITE_APP_VERSION"]
    assert web_assets_args["VITE_LOG_REPORTING_ENABLED"] == web_args["VITE_LOG_REPORTING_ENABLED"]


@pytest.mark.parametrize(
    ("filename", "service_names"),
    [
        ("docker-compose.yml", ("api", "worker")),
        ("docker-compose.prod-cloud.yml", ("api", "api2", "worker")),
    ],
)
def test_auto_tag_model_override_reaches_all_app_services(
    filename: str, service_names: tuple[str, ...]
) -> None:
    repo_root = Path(__file__).resolve().parents[2]
    compose = yaml.safe_load((repo_root / filename).read_text())

    for name in service_names:
        environment = compose["services"][name]["environment"]
        assert environment["BOX_FORGE_AUTO_TAG_MODEL"] == (
            "${BOX_FORGE_AUTO_TAG_MODEL:-qwen3.5-plus}"
        )


CANVAS_ENV_DEFAULTS = {
    "docker-compose.yml": {
        "BOX_FORGE_CANVAS_ENABLED": "${BOX_FORGE_CANVAS_ENABLED:-true}",
        "BOX_FORGE_CANVAS_OPEN_TO_ALL": "${BOX_FORGE_CANVAS_OPEN_TO_ALL:-false}",
        "BOX_FORGE_CANVAS_MAX_NODES": "${BOX_FORGE_CANVAS_MAX_NODES:-200}",
        "BOX_FORGE_CANVAS_SWEEP_INTERVAL_SECONDS": (
            "${BOX_FORGE_CANVAS_SWEEP_INTERVAL_SECONDS:-60}"
        ),
    },
    "docker-compose.prod-cloud.yml": {
        "BOX_FORGE_CANVAS_ENABLED": "${BOX_FORGE_CANVAS_ENABLED:-true}",
        "BOX_FORGE_CANVAS_OPEN_TO_ALL": "${BOX_FORGE_CANVAS_OPEN_TO_ALL:-false}",
        "BOX_FORGE_CANVAS_MAX_NODES": "${BOX_FORGE_CANVAS_MAX_NODES:-200}",
        "BOX_FORGE_CANVAS_SWEEP_INTERVAL_SECONDS": (
            "${BOX_FORGE_CANVAS_SWEEP_INTERVAL_SECONDS:-60}"
        ),
    },
}


@pytest.mark.parametrize(
    ("filename", "service_names"),
    [
        ("docker-compose.yml", ("api", "worker")),
        ("docker-compose.prod-cloud.yml", ("api", "api2", "worker")),
    ],
)
def test_canvas_settings_reach_every_app_service(
    filename: str, service_names: tuple[str, ...]
) -> None:
    """x-app-env 是显式列举：画布配置不登记，.env 里改了也进不了容器（2026-09-03 教训）。"""
    repo_root = Path(__file__).resolve().parents[2]
    compose = yaml.safe_load((repo_root / filename).read_text())
    for name in service_names:
        environment = compose["services"][name]["environment"]
        for key, expected in CANVAS_ENV_DEFAULTS[filename].items():
            assert environment.get(key) == expected, f"{filename}:{name} {key}"


def test_canvas_settings_defaults_keep_direct_startup_closed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("BOX_FORGE_DATABASE_URL", "postgresql+asyncpg://u:p@h:5432/d")
    monkeypatch.setenv("BOX_FORGE_REDIS_URL", "redis://h:6379/0")
    monkeypatch.setenv("BOX_FORGE_JWT_SECRET", "test-secret-32chars-min-aaaaaaaa")
    for key in (
        "BOX_FORGE_CANVAS_ENABLED",
        "BOX_FORGE_CANVAS_OPEN_TO_ALL",
        "BOX_FORGE_CANVAS_MAX_NODES",
        "BOX_FORGE_CANVAS_SWEEP_INTERVAL_SECONDS",
    ):
        monkeypatch.delenv(key, raising=False)
    from app.settings import Settings

    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.canvas_enabled is False
    assert settings.canvas_open_to_all is False
    assert settings.canvas_max_nodes == 200
    assert settings.canvas_sweep_interval_seconds == 60


@pytest.mark.parametrize("filename", ["docker-compose.yml", "docker-compose.prod-cloud.yml"])
def test_portable_configuration_reaches_api_and_worker(filename: str) -> None:
    repo = Path(__file__).resolve().parents[2]
    services = yaml.safe_load((repo / filename).read_text())["services"]
    for service in ("api", "api2", "worker"):
        if service not in services:
            continue
        env = services[service]["environment"]
        assert env["BOX_FORGE_MAX_IN_FLIGHT_GENERATIONS_PER_USER"] == (
            "${BOX_FORGE_MAX_IN_FLIGHT_GENERATIONS_PER_USER:-3}"
        )
        for suffix in (
            "OPENAI_BASE_URL",
            "OPENAI_API_KEY",
            "OPENAI_PROXY",
            "OPENAI_TEXT_MODELS",
            "OPENAI_IMAGE_MODELS",
            "UCLOUD_API_KEY",
            "S3_PUBLIC_PROXY_PREFIX",
        ):
            key = "BOX_FORGE_" + suffix
            assert env[key] == "${" + key + ":-}"
        for suffix in (
            "S3_MANAGE_BUCKET",
            "DISCOVERY_PROVIDER",
            "AUTO_TAG_ADJUDICATOR_MODEL",
            "AUTO_TAG_EMBEDDING_MODEL",
            "SEARCH_RERANK_MODEL",
        ):
            key = "BOX_FORGE_" + suffix
            assert env[key].startswith("${" + key)
    if "api2" in services:
        web_env = services["web"]["environment"]
        assert "BOX_FORGE_S3_PUBLIC_ENDPOINT_URL" in web_env
        assert "BOX_FORGE_S3_BUCKET" in web_env
        assert not any("SECRET" in key or "API_KEY" in key for key in web_env)
        caddy = (repo / "box-forge-web/caddy/Caddyfile.prod").read_text()
        assert "ufileos.com" not in caddy
        assert "{$BOX_FORGE_S3_BUCKET}" in caddy
        assert "{$BOX_FORGE_S3_PUBLIC_ENDPOINT_URL}" in caddy
