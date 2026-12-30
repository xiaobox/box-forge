"""Provider response sanitization helpers.

Provider raw responses can contain generated media as base64 strings. Keeping
those blobs in `generations.provider_response` makes ordinary listing queries
pull TOAST data and can destabilize a small UDB instance. We retain enough
diagnostic metadata to identify the omitted payload without storing the payload
itself.
"""

from __future__ import annotations

import hashlib
from typing import Any

DEFAULT_PROVIDER_RESPONSE_MAX_STRING_CHARS = 4096
OMITTED_LARGE_STRING_MARKER = "large_provider_response_string"


def sanitize_provider_response(
    raw: Any,
    *,
    max_string_chars: int = DEFAULT_PROVIDER_RESPONSE_MAX_STRING_CHARS,
) -> Any:
    """Return a JSON-compatible copy with oversized strings replaced by metadata."""
    if isinstance(raw, dict):
        return {
            key: sanitize_provider_response(value, max_string_chars=max_string_chars)
            for key, value in raw.items()
        }
    if isinstance(raw, list):
        return [
            sanitize_provider_response(value, max_string_chars=max_string_chars) for value in raw
        ]
    if isinstance(raw, str) and len(raw) > max_string_chars:
        if raw.startswith(("https://", "http://")):
            return raw
        return {
            "_omitted": OMITTED_LARGE_STRING_MARKER,
            "chars": len(raw),
            "sha256": hashlib.sha256(raw.encode("utf-8")).hexdigest(),
        }
    return raw


def retain_instruction_diagnostic(previous: Any, current: Any) -> Any:
    """Retain only the explicit adapter instruction, never previous supplier inputs."""
    instruction = previous.get("effective_instruction") if isinstance(previous, dict) else None
    if isinstance(instruction, str):
        return {
            **(current if isinstance(current, dict) else {}),
            "effective_instruction": instruction,
        }
    return current
