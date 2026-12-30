"""内置示例模版的 id 推导（spec §3 X-4 / §5.2，计划 C57）：导出脚本与部署时写入共用。"""

from __future__ import annotations

import json
import uuid
from collections.abc import Mapping
from typing import Any

# 持久化标识必须跨版本稳定，不能随项目名称变化。
BUILTIN_NAMESPACE = uuid.UUID("646dfef6-26b5-5fb0-874d-04b5f81e9641")
# 部署时写入的事务级建议锁（双副本串行）；固定常量，别处不要复用
BUILTIN_SYNC_LOCK_KEY = 7_302_184_651


def canonical_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def template_id_for(key: str) -> uuid.UUID:
    return uuid.uuid5(BUILTIN_NAMESPACE, f"template:{key}")


def asset_id_for(key: str, entry: Mapping[str, Any]) -> uuid.UUID:
    """文件 id = 示例 key + 文件条目（去掉 id 后的全部字段，含各文件校验值）的规范 JSON。

    内容或元数据一变就是新 id、新存储键；同一内容不跨示例共享。"""
    body = {name: value for name, value in entry.items() if name != "id"}
    return uuid.uuid5(BUILTIN_NAMESPACE, f"asset:{key}:{canonical_json(body)}")
