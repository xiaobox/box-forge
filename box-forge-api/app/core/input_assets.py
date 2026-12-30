"""输入资产的中立归一化 helper 与规则违规值对象——不含任何模型知识。

service（create 时按 DB 缓存值快拒）与 worker（提交前按 ffprobe 探针值兜底）共用同一套
取值归一化与「结构化违规」表达，family 规则（Kling-O3 / MiniMax-H3 …）只负责判断
「已取得的值」是否合规；缺值怎么办、要不要探针、探针失败算什么，仍由两侧各自决定。
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from decimal import Decimal

# 多槽位模型（首帧 / 尾帧 / 参考图）前端用全 0 UUID 占空槽，后端各处以它判定「该槽为空」。
NIL_ASSET_ID = uuid.UUID(int=0)


@dataclass(frozen=True)
class RuleViolation:
    """一条输入规则不满足：`message` 给用户 / ValueError，`details` 给 ProviderError.raw。"""

    message: str
    details: dict[str, object] = field(default_factory=dict)


def positive_float(value: object) -> float | None:
    """把 DB / JSON / 探针来的数值统一成正 float；非数值类型、非正数一律 None。"""
    if value is None or not isinstance(value, int | float | str | Decimal):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def format_seconds(seconds: float) -> str:
    return f"{seconds:.1f}"


def has_tail_frame_input(input_asset_ids: Sequence[object]) -> bool:
    """第二个槽位（尾帧）是否真的有资产。兼容 UUID 与字符串两种形态
    （service 拿 pydantic 校验过的 UUID，worker 拿落库后的字符串）。"""
    if len(input_asset_ids) < 2:
        return False
    tail = input_asset_ids[1]
    try:
        tail_id = uuid.UUID(str(tail))
    except ValueError:
        return bool(tail)
    return tail_id != NIL_ASSET_ID
