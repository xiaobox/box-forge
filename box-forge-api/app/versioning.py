"""Deployment version helpers."""

from __future__ import annotations

import json
from pathlib import Path

from app.settings import Settings


def read_published_frontend_version(manifest_path: str) -> str | None:
    if not manifest_path:
        return None
    try:
        parsed = json.loads(Path(manifest_path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None

    version = parsed.get("version") if isinstance(parsed, dict) else None
    if not isinstance(version, str):
        return None
    version = version.strip()
    return version or None


def get_refreshable_client_version(settings: Settings) -> str:
    published_frontend_version = read_published_frontend_version(
        settings.frontend_version_manifest_path
    )
    return published_frontend_version or settings.app_version
