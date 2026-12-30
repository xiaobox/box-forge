"""provider_response cleanup job — trims historical generated-media blobs."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import and_, or_, select

from app.models import Generation
from app.services.provider_response_cleanup import (
    DEFAULT_PROVIDER_RESPONSE_MAX_STRING_CHARS,
    sanitize_provider_response,
)
from app.workers import jobs as _jobs

WEEKLY_PROVIDER_RESPONSE_CLEANUP_OLDER_THAN_DAYS = 7
WEEKLY_PROVIDER_RESPONSE_CLEANUP_BATCH_SIZE = 50


async def cleanup_generation_provider_responses(
    ctx: dict[str, Any],
    older_than_days: int = 7,
    dry_run: bool = False,
    batch_size: int = 200,
    max_string_chars: int = DEFAULT_PROVIDER_RESPONSE_MAX_STRING_CHARS,
) -> dict[str, Any]:
    """Sanitize old generation.provider_response rows in bounded batches.

    `dry_run=True` reports how many rows would change without writing. The job is
    idempotent: already-sanitized rows are scanned but not updated.
    """
    if older_than_days < 0:
        raise ValueError("older_than_days must be >= 0")
    if batch_size <= 0:
        raise ValueError("batch_size must be > 0")

    session_factory = ctx["session_factory"]
    cutoff = datetime.now(UTC) - timedelta(days=older_than_days)
    matched = cleaned = would_clean = 0
    cursor_created_at: datetime | None = None
    cursor_id = None

    async with session_factory() as session:
        while True:
            stmt = select(Generation).where(
                Generation.provider_response.is_not(None),
                Generation.created_at < cutoff,
            )
            if cursor_created_at is not None and cursor_id is not None:
                stmt = stmt.where(
                    or_(
                        Generation.created_at > cursor_created_at,
                        and_(
                            Generation.created_at == cursor_created_at,
                            Generation.id > cursor_id,
                        ),
                    )
                )
            stmt = stmt.order_by(Generation.created_at.asc(), Generation.id.asc()).limit(batch_size)

            rows = list((await session.execute(stmt)).scalars().all())
            if not rows:
                break

            matched += len(rows)
            for gen in rows:
                sanitized = sanitize_provider_response(
                    gen.provider_response,
                    max_string_chars=max_string_chars,
                )
                if sanitized == gen.provider_response:
                    continue
                would_clean += 1
                if not dry_run:
                    gen.provider_response = sanitized
                    cleaned += 1

            last = rows[-1]
            cursor_created_at = last.created_at
            cursor_id = last.id
            if not dry_run:
                await session.commit()

            _jobs._log.info(
                "provider_response_cleanup_progress",
                matched=matched,
                cleaned=cleaned,
                would_clean=would_clean,
                dry_run=dry_run,
                cutoff=cutoff.isoformat(),
            )

    summary = {
        "matched": matched,
        "cleaned": cleaned,
        "would_clean": would_clean,
        "dry_run": dry_run,
        "older_than_days": older_than_days,
    }
    _jobs._log.info("provider_response_cleanup_done", **summary)
    return summary


async def weekly_cleanup_generation_provider_responses(ctx: dict[str, Any]) -> dict[str, Any]:
    """Weekly safety-net cleanup for stale provider raw responses."""
    return await cleanup_generation_provider_responses(
        ctx,
        older_than_days=WEEKLY_PROVIDER_RESPONSE_CLEANUP_OLDER_THAN_DAYS,
        dry_run=False,
        batch_size=WEEKLY_PROVIDER_RESPONSE_CLEANUP_BATCH_SIZE,
    )
