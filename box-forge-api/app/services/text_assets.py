"""文本作品（assets.kind='text'）的元数据与读取权限。text spec §4.2、§4.3。"""

from __future__ import annotations

import hashlib
import uuid
from collections.abc import Mapping
from typing import Any

from app.models import User

# 卡片摘要长度（text spec §4.2「前 300 字」）；按 Unicode 码位截取。
TEXT_EXCERPT_CHARS = 300


def build_text_asset_metadata(
    data: bytes, provider_meta: Mapping[str, Any] | None
) -> dict[str, Any]:
    """正文字节 + provider 附带信息 → assets.extra_metadata。

    content_sha256 按存储的 UTF-8 字节计算，画布算输入指纹时直接用它，不必读正文。
    """
    text = data.decode("utf-8", errors="replace")
    meta = dict(provider_meta or {})
    usage = meta.get("usage")
    return {
        "excerpt": text[:TEXT_EXCERPT_CHARS],
        "char_count": len(text),
        "content_sha256": hashlib.sha256(data).hexdigest(),
        "finish_reason": meta.get("finish_reason"),
        "truncated": bool(meta.get("truncated", False)),
        "usage": dict(usage) if isinstance(usage, Mapping) else {},
    }


def can_view_text_asset(
    viewer: User, *, owner_id: uuid.UUID, owner_primary_team_id: uuid.UUID | None
) -> bool:
    """全文读取权限（text spec §4.3）：本人；system_admin；归属人**当前**一级团队由自己
    管辖的 team_admin（与 GET /admin/usage/users/{id}/works 的范围一致）。"""
    if viewer.id == owner_id:
        return True
    if viewer.role == "system_admin":
        return True
    return (
        viewer.role == "team_admin"
        and viewer.managed_primary_team_id is not None
        and viewer.managed_primary_team_id == owner_primary_team_id
    )
