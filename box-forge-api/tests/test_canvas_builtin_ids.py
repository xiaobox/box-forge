"""内置示例模版的 id 推导（spec §3 X-4，计划 C57）。"""

from __future__ import annotations

import uuid

from app.canvas.builtin_examples.ids import (
    BUILTIN_NAMESPACE,
    BUILTIN_SYNC_LOCK_KEY,
    asset_id_for,
    canonical_json,
    template_id_for,
)


def test_namespace_and_template_ids_are_pinned() -> None:
    # 钉死：改了命名空间或推导规则，已部署环境里的示例会被当成新模版，旧行变成孤儿
    assert str(BUILTIN_NAMESPACE) == "646dfef6-26b5-5fb0-874d-04b5f81e9641"
    assert str(template_id_for("ad-localization")) == "2f604309-6aa9-524a-bc9d-ecc6d37ebc90"
    assert str(template_id_for("character-trailer")) == "bc43fb3b-5c64-54ce-acf2-813597de4415"
    assert str(template_id_for("dropdown-basics")) == "f6c15c2e-2399-5181-9c3a-7bbeccc9ab22"


def test_canonical_json_ignores_key_order_and_keeps_chinese() -> None:
    assert canonical_json({"b": 1, "a": "示例"}) == canonical_json({"a": "示例", "b": 1})
    assert canonical_json({"a": "示例"}) == '{"a":"示例"}'


def _entry(**overrides: object) -> dict[str, object]:
    entry: dict[str, object] = {
        "media": "image",
        "mime_type": "image/webp",
        "width": 10,
        "height": 10,
        "duration_seconds": None,
        "name": "截图",
        "text_excerpt": None,
        "original": {"file": "demo/aaaa.webp", "sha256": "a" * 64, "size": 3},
        "thumb": None,
        "card": None,
    }
    entry.update(overrides)
    return entry


def test_asset_id_ignores_id_field_and_changes_with_content() -> None:
    base = asset_id_for("demo", _entry())
    assert isinstance(base, uuid.UUID)
    assert asset_id_for("demo", {**_entry(), "id": "anything"}) == base
    assert asset_id_for("other", _entry()) != base  # 不跨示例共享
    changed = {"file": "demo/bbbb.webp", "sha256": "b" * 64, "size": 3}
    assert asset_id_for("demo", _entry(original=changed)) != base
    assert asset_id_for("demo", _entry(name="改名")) != base


def test_lock_key_fits_bigint() -> None:
    assert 0 < BUILTIN_SYNC_LOCK_KEY < 2**63
