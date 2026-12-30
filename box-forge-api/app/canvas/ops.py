"""画布写入引擎（纯函数）：属性级 last-writer-wins + 逐条校验 + 被拒原样回滚。

自 growth 分支 app/growth/canvas_ops.py 通用化（接口约定 §4.1）：
允许哪些根、谁能写什么、写完之后什么算合法，全部由注入的 CanvasRules 决定，
本模块不认识任何节点类型。服务端在事务里调用它，再把落地的 op 写入 canvas_ops 并推送。
"""

from __future__ import annotations

import copy
from dataclasses import dataclass
from typing import Any, Protocol, cast

_MISSING = object()


@dataclass(frozen=True)
class Rejection:
    index: int
    reason: str


@dataclass(frozen=True)
class ApplyResult:
    snapshot: dict[str, Any]
    applied: list[dict[str, Any]]
    rejected: list[Rejection]


class CanvasRules(Protocol):
    roots: frozenset[str]

    def prepare(self, ops: list[Any], context: Any, *, origin: str) -> Any:
        """整批 op 逐条应用之前调用一次，返回交给 check 的 context（不需要就原样返回）。
        用来让规则看见同一批里稍后才写入的内容，例如撤销时「先加回连线、再恢复引用」；
        origin 是本批的写入者，供规则核对 context 与写入者是否配套。
        ops 是未经校验的原始载荷，只读，不得修改。"""
        ...

    def permission(self, op: dict[str, Any], path: list[Any], *, origin: str) -> str | None:
        """这条 op 以 origin 身份能不能写；None = 可以，否则返回原因码。"""
        ...

    def check(
        self,
        working: dict[str, Any],
        path: list[Any],
        op: dict[str, Any],
        *,
        before: Any,
        context: Any,
    ) -> str | None:
        """op 已落到 working 上之后调用；before 是这一项（path[:2]）落地前的深拷贝，
        新增时为 None。working 只读，不得在这里修改它——引擎撤销靠的是自己记的
        prior 值，规则对象改了 working 不会被撤销覆盖，会把被拒的写入悄悄留在文档里。"""
        ...


def _get(container: Any, path: list[Any]) -> Any:
    cur = container
    for key in path:
        if isinstance(cur, dict) and isinstance(key, str) and key in cur:
            cur = cur[key]
        elif (
            isinstance(cur, list)
            and isinstance(key, int)
            and not isinstance(key, bool)
            and 0 <= key < len(cur)
        ):
            cur = cur[key]
        else:
            return _MISSING
    return cur


def _revert_slot(
    parent: Any,
    key: Any,
    prior: Any,
    *,
    was_list_delete: bool,
    dict_order_before_delete: list[Any] | None,
) -> None:
    """把 op 唯一动过的那一格放回原样（prior 为 _MISSING 表示那时这一格不存在）。

    列表上的 del 会让后面的元素整体前移一格，直接 `parent[key] = prior` 只会覆盖错位后
    的邻居、把真正的最后一个元素悄悄丢掉；撤销必须用 insert 把元素塞回原来的位置
    （`list.insert` 在 index 越界时会自然落到末尾，删最后一个元素也不用特殊处理）。
    字典上的 del 同理：直接 `parent[key] = prior` 会把键接到末尾、打乱原来的键顺序，
    所以按删之前记下的键顺序整张重排（只在被拒的 del 上发生）。prior 为 _MISSING
    只可能是字典上新落的键，删掉即可；绝不把占位对象写进文档。
    """
    if was_list_delete:
        if isinstance(parent, list) and isinstance(key, int):
            parent.insert(key, prior)
        return
    if prior is _MISSING:
        if isinstance(parent, dict):
            parent.pop(key, None)
        return
    if isinstance(parent, dict):
        parent[key] = prior
        if dict_order_before_delete is not None:
            reordered = {k: parent[k] for k in dict_order_before_delete}
            parent.clear()
            parent.update(reordered)
    elif isinstance(parent, list) and isinstance(key, int) and 0 <= key < len(parent):
        parent[key] = prior


def _valid_path(path: Any, roots: frozenset[str]) -> bool:
    return (
        isinstance(path, list)
        and len(path) >= 2
        and all(isinstance(s, (str, int)) and not isinstance(s, bool) for s in path)
        and path[0] in roots
        and isinstance(path[1], str)
    )


def _apply_one(
    working: dict[str, Any],
    op: dict[str, Any],
    path: list[Any],
    rules: CanvasRules,
    context: Any,
) -> str | None:
    """把 op 直接落到 working 上——不整份深拷贝，只记住 op 触达的这一个槽位原来的值，
    跑完 `rules.check` 校验，校验不过就把这一个槽位原样放回去。一条 op 的写入面永远
    只有 `parent[key]` 这一格（add/set/del 都只碰这一格），撤销这一格就等于这条 op
    从没发生过，不需要为了『万一要撤销』把整份画布深拷贝一遍——画布大、批量写多了
    那样做是 O(ops × 画布大小)。
    """
    items = working.get(path[0])
    if not isinstance(items, dict):
        return "missing"
    before = copy.deepcopy(items[path[1]]) if path[1] in items else None
    action = op.get("op")
    parent = _get(working, path[:-1])
    key = path[-1]
    if parent is _MISSING or not isinstance(parent, (dict, list)):
        return "missing"
    current = _get(parent, [key])
    if "if_match" in op and current != op["if_match"]:
        return "conflict"
    prior = copy.deepcopy(current) if current is not _MISSING else _MISSING
    was_list_delete = False
    dict_order_before_delete: list[Any] | None = None
    if action == "add":
        if not isinstance(parent, dict) or not isinstance(key, str):
            return "bad_path"
        if current is not _MISSING:
            return "exists"
        parent[key] = copy.deepcopy(op.get("value"))
    elif action == "set":
        # 与 growth canvas_ops.py:320 一致：只在字典里、用字符串键、且不是整项时才能新建缺的键
        if current is _MISSING and (
            len(path) == 2 or not isinstance(parent, dict) or not isinstance(key, str)
        ):
            return "missing"
        parent[key] = copy.deepcopy(op.get("value"))
    else:
        if current is _MISSING:
            return "missing"
        was_list_delete = isinstance(parent, list)
        if isinstance(parent, dict):
            dict_order_before_delete = list(parent)
        del parent[key]
    reason = rules.check(working, path, op, before=before, context=context)
    if reason is not None:
        _revert_slot(
            parent,
            key,
            prior,
            was_list_delete=was_list_delete,
            dict_order_before_delete=dict_order_before_delete,
        )
    return reason


def apply_ops(
    snapshot: dict[str, Any],
    ops: list[dict[str, Any]],
    *,
    origin: str,
    rules: CanvasRules,
    context: Any,
) -> ApplyResult:
    working = copy.deepcopy(snapshot)
    applied: list[dict[str, Any]] = []
    rejected: list[Rejection] = []
    # 落库前的 payload 未必守类型标注：转成 list[Any] 让 isinstance 检查在运行时真正生效
    raw_ops: list[Any] = ops
    context = rules.prepare(raw_ops, context, origin=origin)
    for index, op in enumerate(raw_ops):
        if not isinstance(op, dict):
            rejected.append(Rejection(index, "bad_path"))
            continue
        path = op.get("path")
        if not _valid_path(path, rules.roots) or op.get("op") not in ("add", "set", "del"):
            rejected.append(Rejection(index, "bad_path"))
            continue
        path = cast("list[Any]", path)
        reason = rules.permission(op, path, origin=origin)
        if reason is None:
            reason = _apply_one(working, op, path, rules, context)
        if reason is None:
            applied.append(op)
        else:
            rejected.append(Rejection(index, reason))
    return ApplyResult(snapshot=working, applied=applied, rejected=rejected)
