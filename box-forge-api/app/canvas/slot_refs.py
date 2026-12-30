"""节点评估与视频检查共用的小件：槽位里的引用、视频时长的说法。只依赖 prompting.ref_key。
evaluate 与 evaluate_video 都从这里取，依赖只有一个方向：
evaluate → evaluate_video → slot_refs。"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from app.canvas.prompting import ref_key

SINGLE_ROLES = frozenset({"first", "last", "ref_video", "edit_video"})
DURATION_UNKNOWN = "读取不到这段视频的时长，请换一段视频"


def seconds_text(value: float) -> str:
    return f"{value:.1f}".rstrip("0").rstrip(".")


def slot_refs(data: Mapping[str, Any], role: str) -> list[tuple[str, str]]:
    """槽位里的引用（("edge" | "asset", id)），形状不对的略过。"""
    raw = data.get(role)
    if role in SINGLE_ROLES:
        items = [raw] if raw is not None else []
    else:
        items = raw if isinstance(raw, list) else []
    return [key for key in (ref_key(item) for item in items) if key is not None]
