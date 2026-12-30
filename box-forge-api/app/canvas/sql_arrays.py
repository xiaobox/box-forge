"""不定长 id 列表的 SQL 数组参数：配合 any_() 作为单个参数传入，不展开成 IN (...)（仓库红线）。"""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from typing import Any

from sqlalchemy import ARRAY, String, Uuid, literal


def uuid_array(ids: Iterable[uuid.UUID]) -> Any:
    """素材 / 生成 / 节点运行这类 UUID 列表。"""
    return literal(list(ids), type_=ARRAY(Uuid(as_uuid=True)))


def text_array(values: Iterable[str]) -> Any:
    """同 uuid_array，用于节点 id 这类文本列表。"""
    return literal(list(values), type_=ARRAY(String))
