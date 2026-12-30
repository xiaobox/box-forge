"""运行全部的计划（spec §7.1 / §7.4、计划 C12）：纯函数。

- plan_order：文档里全部生成节点按依赖排序（上游在前）。同一时刻可以开始的节点按画布位置排
  （x 小的先、x 相同 y 小的先、再按节点 id），结果稳定、可重复，与读图的顺序一致。
- plan_dependencies：每个计划内节点依赖的计划内上游生成节点。
写入规则不允许成环（rules.py）。脏数据里若有环，排序会卡住（剩下的节点都还有没排的上游），这时按
同一位置规则放行剩下节点里最靠前的环上节点，再接着排。只有被放行的节点会排在它的部分上游之前；其余节点
（环上其余节点、被环挡住的下游）都排在各自全部上游之后。依赖只保留「上游排在前面」的边，被放行的节点
不等排在它后面的上游，不会出现两个节点互相等、运行永远收不了尾。坐标不是有限数（含布尔、超大整数）
按 0 算。
"""

from __future__ import annotations

import heapq
from collections.abc import Mapping, Sequence
from typing import Any

from app.canvas.rules import GENERATE_TYPES, finite_number


def _mapping(value: Any) -> Mapping[str, Any]:
    return value if isinstance(value, Mapping) else {}


def _coordinate(value: Any) -> float:
    return float(value) if finite_number(value) else 0.0


def generate_nodes(snapshot: Any) -> dict[str, Mapping[str, Any]]:
    nodes = _mapping(_mapping(snapshot).get("nodes"))
    return {
        nid: n
        for nid, n in nodes.items()
        if isinstance(n, Mapping) and n.get("type") in GENERATE_TYPES
    }


def generate_edges(snapshot: Any) -> list[tuple[str, str]]:
    """两端都是生成节点的连线（去重、去掉自连），按出现顺序。"""
    gen = generate_nodes(snapshot)
    seen: set[tuple[str, str]] = set()
    out: list[tuple[str, str]] = []
    for raw in _mapping(_mapping(snapshot).get("edges")).values():
        if not isinstance(raw, Mapping):
            continue
        source, target = raw.get("source"), raw.get("target")
        if not isinstance(source, str) or not isinstance(target, str) or source == target:
            continue
        pair = (source, target)
        if source in gen and target in gen and pair not in seen:
            seen.add(pair)
            out.append(pair)
    return out


def _on_cycle(start: str, children: Mapping[str, list[str]], pending: set[str]) -> bool:
    """start 沿还没排的节点之间的连线能不能走回自己。"""
    seen: set[str] = set()
    stack = [c for c in children[start] if c in pending]
    while stack:
        nid = stack.pop()
        if nid == start:
            return True
        if nid not in seen:
            seen.add(nid)
            stack.extend(c for c in children[nid] if c in pending)
    return False


def plan_order(snapshot: Any) -> list[str]:
    gen = generate_nodes(snapshot)

    def key(nid: str) -> tuple[float, float, str]:
        node = gen[nid]
        return (_coordinate(node.get("x")), _coordinate(node.get("y")), nid)

    indegree = dict.fromkeys(gen, 0)
    children: dict[str, list[str]] = {nid: [] for nid in gen}
    for source, target in generate_edges(snapshot):
        children[source].append(target)
        indegree[target] += 1
    ready = [key(nid) for nid, degree in indegree.items() if degree == 0]
    heapq.heapify(ready)
    order: list[str] = []
    placed: set[str] = set()
    while len(order) < len(gen):
        if not ready:
            # 卡住说明剩下的节点里有环：放行最靠前的环上节点（它的入度记成 0，环上上游
            # 排到时再减只会变负，不会让它第二次进堆）
            pending = set(gen) - placed
            forced = next(n for n in sorted(pending, key=key) if _on_cycle(n, children, pending))
            indegree[forced] = 0
            heapq.heappush(ready, key(forced))
        nid = heapq.heappop(ready)[2]
        order.append(nid)
        placed.add(nid)
        for child in children[nid]:
            indegree[child] -= 1
            if indegree[child] == 0:
                heapq.heappush(ready, key(child))
    return order


def plan_dependencies(snapshot: Any, plan: Sequence[str]) -> dict[str, list[str]]:
    position = {nid: i for i, nid in enumerate(plan)}
    deps: dict[str, list[str]] = {nid: [] for nid in plan}
    edges = [e for e in generate_edges(snapshot) if e[0] in position and e[1] in position]
    for source, target in sorted(edges, key=lambda e: position[e[0]]):
        if position[source] < position[target] and source not in deps[target]:
            deps[target].append(source)
    return deps


def node_names(snapshot: Any) -> dict[str, str]:
    return {nid: str(node.get("name") or nid) for nid, node in generate_nodes(snapshot).items()}
