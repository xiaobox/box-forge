"""Frozen 0027 canvas bridge SQL, shared by Alembic and create_all fixtures.

Do not change this version for future policies: introduce a new version instead.
Only parent -> grant synchronization is permitted; the application owns auditing.
"""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

INSTALL_CANVAS_BRIDGE_SQL = (
    """
    CREATE OR REPLACE FUNCTION sync_canvas_feature_access_user_v1() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
        IF NEW.canvas_enabled THEN
            INSERT INTO feature_access_grants
                (id, feature_key, user_id, created_at, updated_at)
            VALUES (gen_random_uuid(), 'canvas', NEW.id, now(), now())
            ON CONFLICT (feature_key, user_id) WHERE user_id IS NOT NULL DO NOTHING;
        ELSE
            DELETE FROM feature_access_grants
            WHERE feature_key = 'canvas' AND user_id = NEW.id;
        END IF;
        RETURN NEW;
    END;
    $$
    """,
    """
    CREATE OR REPLACE FUNCTION sync_canvas_feature_access_team_v1() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
        IF NEW.canvas_enabled THEN
            INSERT INTO feature_access_grants
                (id, feature_key, secondary_team_id, created_at, updated_at)
            VALUES (gen_random_uuid(), 'canvas', NEW.id, now(), now())
            ON CONFLICT (feature_key, secondary_team_id)
                WHERE secondary_team_id IS NOT NULL DO NOTHING;
        ELSE
            DELETE FROM feature_access_grants
            WHERE feature_key = 'canvas' AND secondary_team_id = NEW.id;
        END IF;
        RETURN NEW;
    END;
    $$
    """,
    """
    CREATE TRIGGER trg_canvas_feature_access_user
    AFTER INSERT OR UPDATE OF canvas_enabled ON users
    FOR EACH ROW EXECUTE FUNCTION sync_canvas_feature_access_user_v1()
    """,
    """
    CREATE TRIGGER trg_canvas_feature_access_team
    AFTER INSERT OR UPDATE OF canvas_enabled ON teams_secondary
    FOR EACH ROW EXECUTE FUNCTION sync_canvas_feature_access_team_v1()
    """,
)

DROP_CANVAS_BRIDGE_SQL = (
    "DROP TRIGGER trg_canvas_feature_access_user ON users",
    "DROP TRIGGER trg_canvas_feature_access_team ON teams_secondary",
    "DROP FUNCTION sync_canvas_feature_access_user_v1()",
    "DROP FUNCTION sync_canvas_feature_access_team_v1()",
)


async def install_canvas_bridge(connection: AsyncConnection) -> None:
    """Install the fixed bridge within the caller's schema transaction."""
    for statement in INSTALL_CANVAS_BRIDGE_SQL:
        await connection.execute(text(statement))


async def drop_canvas_bridge(connection: AsyncConnection) -> None:
    """Remove this version's bridge within the caller's transaction."""
    for statement in DROP_CANVAS_BRIDGE_SQL:
        await connection.execute(text(statement))
