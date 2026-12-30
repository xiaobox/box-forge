"""Personal Access Token 服务：创建 / 验证 / 撤销 / 列表。

设计约定（参见 CLI PAT spec §4）：
- 明文格式：bf_<prefix>_<secret>
  - prefix：10-12 位 URL-safe 字符（用于 UI 显示/日志定位）
  - secret：secrets.token_urlsafe(32)（≥ 32 bytes entropy）
- DB 只存 HMAC-SHA256(key=jwt_secret) hex digest；明文一次性返回，之后不可复现
- 所有失败路径 verify_token 一律返回 None（spec §4.4 防探测）
- last_used_at 更新是 best-effort：失败只 warn，不阻断请求
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.api_token import ApiToken
from app.models.user import User
from app.observability.logging import get_logger

logger = get_logger(__name__)

# spec §4.3 default scope list
DEFAULT_SCOPES: list[str] = [
    "models:read",
    "generation:create",
    "generation:read",
    "asset:upload",
    "asset:download",
]

_PREFIX_HEX_BYTES = 5  # hex(5 bytes) = 10 hex chars; no underscores in hex → split-safe


@dataclass(frozen=True)
class VerifiedApiToken:
    user: User
    scopes: frozenset[str]


# ---------------------------------------------------------------------------
# Public helpers
# ---------------------------------------------------------------------------


def hash_token(plaintext: str, *, jwt_secret: str) -> str:
    """HMAC-SHA256(key=jwt_secret) of plaintext; returns hex digest (64 chars)."""
    return hmac.new(
        jwt_secret.encode("utf-8"),
        plaintext.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def parse_token(plaintext: str) -> tuple[str, str] | None:
    """Parse plaintext token into (prefix, full_plaintext).

    Returns None if the format is invalid (not bf_<prefix>_<secret>).
    """
    if not plaintext.startswith("bf_"):
        return None
    parts = plaintext.split("_", 2)
    if len(parts) != 3:
        return None
    _, prefix, secret = parts
    if not prefix or not secret:
        return None
    return prefix, plaintext


# ---------------------------------------------------------------------------
# Service functions
# ---------------------------------------------------------------------------


async def create_token(
    session: AsyncSession,
    *,
    owner_user_id: uuid.UUID,
    name: str,
    expires_in_days: int | None,
    scopes: list[str] | None,
    jwt_secret: str,
    default_ttl_days: int,
) -> tuple[ApiToken, str]:
    """Create a new PAT. Returns (db_row, plaintext_token).

    Plaintext is returned exactly once; only the HMAC hash is persisted.
    """
    prefix = secrets.token_hex(_PREFIX_HEX_BYTES)  # 10 hex chars, no underscores
    secret = secrets.token_urlsafe(32)
    plaintext = f"bf_{prefix}_{secret}"

    token_hash = hash_token(plaintext, jwt_secret=jwt_secret)

    if scopes is None:
        resolved_scopes = list(DEFAULT_SCOPES)
    else:
        resolved_scopes = list(scopes)

    if expires_in_days is None:
        expires_in_days = default_ttl_days

    expires_at = datetime.now(UTC) + timedelta(days=expires_in_days)

    row = ApiToken(
        owner_user_id=owner_user_id,
        name=name,
        token_prefix=prefix,
        token_hash=token_hash,
        scopes=resolved_scopes,
        expires_at=expires_at,
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)

    return row, plaintext


async def verify_token_with_scopes(
    session: AsyncSession,
    plaintext: str,
    *,
    jwt_secret: str,
) -> VerifiedApiToken | None:
    """Verify a plaintext PAT and return owner + scopes, or None on any failure.

    Failure modes (all return None, no distinction — spec §4.4):
    - malformed / missing token
    - hash not found in DB
    - token expired
    - token revoked
    - owner user disabled / not found
    """
    parsed = parse_token(plaintext)
    if parsed is None:
        return None

    prefix, _ = parsed

    # Spec §4.4: prefix is non-secret lookup hint; hash compare provides constant-time defense
    result = await session.execute(
        select(ApiToken).where(
            ApiToken.token_prefix == prefix,
            ApiToken.revoked_at.is_(None),
        )
    )
    row = result.scalar_one_or_none()
    if row is None:
        return None

    # Constant-time hash compare against freshly computed hash
    token_hash = hash_token(plaintext, jwt_secret=jwt_secret)
    if not hmac.compare_digest(row.token_hash, token_hash):
        return None

    now = datetime.now(UTC)

    if row.expires_at is not None and row.expires_at < now:
        return None

    user_result = await session.execute(select(User).where(User.id == row.owner_user_id))
    user = user_result.scalar_one_or_none()
    if user is None:
        return None

    if user.status != "active":
        return None

    scopes = frozenset(row.scopes or [])

    # best-effort last_used_at update — failure must not block
    try:
        row.last_used_at = now
        await session.commit()
    except Exception as exc:
        await session.rollback()
        logger.warning(
            "api_token_last_used_at_update_failed",
            token_id=str(row.id),
            error=str(exc),
        )

    return VerifiedApiToken(user=user, scopes=scopes)


async def verify_token(
    session: AsyncSession,
    plaintext: str,
    *,
    jwt_secret: str,
) -> User | None:
    """Backward-compatible helper for callers that only need the owner User."""
    verified = await verify_token_with_scopes(session, plaintext, jwt_secret=jwt_secret)
    return verified.user if verified is not None else None


async def revoke_token(
    session: AsyncSession,
    token_id: uuid.UUID,
    *,
    owner_user_id: uuid.UUID,
) -> bool:
    """Revoke a token. Returns True on success, False if not found or wrong owner."""
    result = await session.execute(select(ApiToken).where(ApiToken.id == token_id))
    row = result.scalar_one_or_none()
    if row is None:
        return False
    if row.owner_user_id != owner_user_id:
        return False

    if row.revoked_at is None:
        row.revoked_at = datetime.now(UTC)
        await session.commit()
    return True


async def list_user_tokens(
    session: AsyncSession,
    owner_user_id: uuid.UUID,
) -> list[ApiToken]:
    """Return all tokens owned by the given user (active + revoked), most-recent-first."""
    result = await session.execute(
        select(ApiToken)
        .where(ApiToken.owner_user_id == owner_user_id)
        .order_by(ApiToken.created_at.desc())
    )
    return list(result.scalars().all())


async def count_active_tokens(
    session: AsyncSession,
    owner_user_id: uuid.UUID,
) -> int:
    """Count tokens that are not revoked AND not expired (active by spec §4.5 cap logic).

    Active = revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW()).
    """
    now = datetime.now(UTC)
    result = await session.execute(
        select(func.count())
        .select_from(ApiToken)
        .where(
            ApiToken.owner_user_id == owner_user_id,
            ApiToken.revoked_at.is_(None),
            (ApiToken.expires_at.is_(None)) | (ApiToken.expires_at > now),
        )
    )
    return result.scalar_one()
