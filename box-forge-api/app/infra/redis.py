"""异步 Redis 客户端（与 arq 的 RedisSettings 独立，专给 SSE pubsub 用）。"""

from __future__ import annotations

from typing import cast

import redis.asyncio as redis

from app.settings import Settings


def create_redis_client(settings: Settings) -> redis.Redis:
    """根据 Settings.redis_url 建一个 async Redis 客户端。"""
    return cast(redis.Redis, redis.from_url(settings.redis_url, decode_responses=True))
