"""节点输入指纹（spec §7.6、计划 C8）：只由节点配置与输入内容决定，
与画布 id、运行 id、节点名无关。"""

from __future__ import annotations

import hashlib
import json
import uuid
from collections.abc import Mapping
from typing import Any

FINGERPRINT_VERSION = 1


def text_sha256(text: str) -> str:
    """与文本作品元数据 content_sha256 同一口径（UTF-8 字节的 SHA-256）。"""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _json_value(value: object) -> str:
    """只放行 UUID（转成字符串）。其他非 JSON 类型直接报错，不悄悄转字符串：
    集合的顺序、对象的默认表示跨进程不稳，指纹会永远对不上。"""
    if isinstance(value, uuid.UUID):
        return str(value)
    raise TypeError(f"指纹载荷里不能有 {type(value).__name__}")


def fingerprint(payload: Mapping[str, Any]) -> str:
    """规范化 JSON（键排序、紧凑、ensure_ascii=False）的 SHA-256；版本号最后写入，载荷盖不掉。"""
    body = {**payload, "v": FINGERPRINT_VERSION}
    raw = json.dumps(
        body, sort_keys=True, ensure_ascii=False, separators=(",", ":"), default=_json_value
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()
