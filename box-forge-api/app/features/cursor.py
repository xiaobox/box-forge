"""Validated, query-bound keyset cursors, ordered by display name then UUID."""

import base64
import binascii
import json
from uuid import UUID

from fastapi import HTTPException


def validate_query(subject_type: str, q: str, grant: str, limit: int) -> None:
    if subject_type not in ("user", "secondary_team") or grant not in ("all", "granted"):
        raise HTTPException(status_code=422, detail="无效的功能权限筛选")
    if len(q) > 60 or "\0" in q or not 1 <= limit <= 100:
        raise HTTPException(status_code=422, detail="搜索最多60字且不能包含NUL；每页1到100项")


def encode_cursor(
    feature_key: str, subject_type: str, q: str, grant: str, name: str, subject_id: UUID
) -> str:
    payload = [1, feature_key, subject_type, q, grant, name, str(subject_id)]
    return base64.urlsafe_b64encode(json.dumps(payload, ensure_ascii=False).encode()).decode()


def decode_cursor(
    value: str | None, feature_key: str, subject_type: str, q: str, grant: str
) -> tuple[str, UUID] | None:
    if value is None:
        return None
    try:
        if len(value) > 4096:
            raise ValueError("oversized cursor")
        payload = json.loads(base64.b64decode(value, altchars=b"-_", validate=True))
        if (
            not isinstance(payload, list)
            or len(payload) != 7
            or payload[:5] != [1, feature_key, subject_type, q, grant]
        ):
            raise ValueError("query mismatch")
        if (
            not isinstance(payload[5], str)
            or len(payload[5]) > 128
            or "\0" in payload[5]
            or not isinstance(payload[6], str)
        ):
            raise ValueError("invalid key")
        return payload[5], UUID(payload[6])
    except (ValueError, TypeError, UnicodeError, binascii.Error) as exc:
        raise HTTPException(status_code=422, detail="分页游标无效或与筛选条件不符") from exc


def search_pattern(q: str) -> str:
    return "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
