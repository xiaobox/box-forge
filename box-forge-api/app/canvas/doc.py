"""画布文档纯函数：空文档、卡片默认尺寸、首页流程缩略图（spec §3.2 / §9.2）。

CARD_SIZE 与前端 features/canvas/lib/nodeRegistry.ts 的卡片宽度一致（高度是缩略图用的近似值）。
"""

from __future__ import annotations

import copy
from collections.abc import Mapping
from typing import Any

from app.canvas.rules import REF_LIST_KEYS, REF_SINGLE_KEYS, finite_number

CARD_SIZE: dict[str, tuple[float, float]] = {
    "upload": (248.0, 176.0),
    "library": (248.0, 176.0),
    "text": (248.0, 132.0),
    "dropdown": (248.0, 104.0),
    "gen_text": (288.0, 148.0),
    "gen_image": (288.0, 148.0),
    "gen_video": (288.0, 148.0),
    "gen_voice": (288.0, 148.0),
    "note": (220.0, 112.0),
}
GROUP_OF: dict[str, str] = {
    "upload": "input",
    "library": "input",
    "text": "input",
    "dropdown": "input",
    "gen_text": "generate",
    "gen_image": "generate",
    "gen_video": "generate",
    "gen_voice": "generate",
    "note": "note",
}


# 当前代码写出的画布文档版本：新建空白画布、通过模版新建、应用模版都写这个值
DOC_SCHEMA_VERSION = 1


def empty_snapshot() -> dict[str, Any]:
    return {"nodes": {}, "edges": {}}


def snapshot_nodes(snapshot: Any) -> Mapping[str, Any]:
    """文档的节点表；结构不对时当空表。"""
    nodes = snapshot.get("nodes") if isinstance(snapshot, Mapping) else None
    return nodes if isinstance(nodes, Mapping) else {}


def snapshot_edges(snapshot: Any) -> Mapping[str, Any]:
    """文档的连线表；结构不对时当空表。"""
    edges = snapshot.get("edges") if isinstance(snapshot, Mapping) else None
    return edges if isinstance(edges, Mapping) else {}


def count_flow_nodes(snapshot: Any) -> int:
    """模版展示的节点数：便签只是说明、不参与流程，不计入。"""
    return sum(
        1
        for value in snapshot_nodes(snapshot).values()
        if not (isinstance(value, Mapping) and value.get("type") == "note")
    )


# 缩略图只用到的字段：首页列表在 SQL 里只投影这几个（service.thumbnail_source），不搬正文
THUMB_NODE_FIELDS: tuple[str, ...] = ("type", "x", "y", "w", "h")
THUMB_EDGE_FIELDS: tuple[str, ...] = ("source", "target")


def thumbnail_of(snapshot: Any) -> dict[str, Any]:
    """首页流程缩略图；快照结构不对的部分直接跳过，任何输入都不抛异常。"""
    if not isinstance(snapshot, Mapping):
        return {"nodes": [], "edges": []}
    raw_nodes = snapshot.get("nodes")
    raw_edges = snapshot.get("edges")
    nodes: Mapping[str, Any] = raw_nodes if isinstance(raw_nodes, Mapping) else {}
    edges: Mapping[str, Any] = raw_edges if isinstance(raw_edges, Mapping) else {}
    index: dict[str, int] = {}
    out_nodes: list[dict[str, Any]] = []
    for node_id, node in nodes.items():
        if not isinstance(node, Mapping):
            continue
        if not (finite_number(node.get("x")) and finite_number(node.get("y"))):
            continue
        node_type = str(node.get("type"))
        width, height = CARD_SIZE.get(node_type, (248.0, 140.0))
        index[node_id] = len(out_nodes)
        out_nodes.append(
            {
                "x": float(node["x"]),
                "y": float(node["y"]),
                "w": float(node["w"]) if finite_number(node.get("w")) else width,
                "h": float(node["h"]) if finite_number(node.get("h")) else height,
                "group": GROUP_OF.get(node_type, "input"),
            }
        )
    out_edges: list[list[int]] = []
    for edge in edges.values():
        if not isinstance(edge, Mapping):
            continue
        source, target = edge.get("source"), edge.get("target")
        # 端点先确认是字符串再查表：列表之类的不可哈希值直接查会抛 TypeError
        if isinstance(source, str) and isinstance(target, str):
            if source in index and target in index:
                out_edges.append([index[source], index[target]])
    return {"nodes": out_nodes, "edges": out_edges}


# 生成节点 data 里放引用的字段（连线 / 本机附件）；写节点时先清空，连线加好后再整份写回。
# 从规则的引用键派生，规则加了引用槽这里自动跟上
REF_FIELDS: tuple[str, ...] = ("text_order", *REF_LIST_KEYS, *REF_SINGLE_KEYS)


def _empty_ref(key: str) -> Any:
    return None if key in REF_SINGLE_KEYS else []


def _has_ref(value: Any) -> bool:
    return bool(value) if isinstance(value, list) else value is not None


def snapshot_to_add_ops(snapshot: Mapping[str, Any]) -> list[dict[str, Any]]:
    """把整份文档拆成对空文档的写入（第 4 批 spec §7.1 / §9）：应用模版、模版编辑器保存都走它，
    写入规则一条不漏。

    源自 growth 分支 app/growth/canvas_doc.py 的同名函数，那里是「全部节点 → 全部连线」两段；
    画布的规则要求槽位与 text_order 里引用的连线在写入时已经连上（ref_not_connected），所以这里
    三段：先加节点（引用位留空）→ 再加连线 → 最后对带引用的节点整份写回 data（与演示脚本
    seed_canvas_examples.Doc.ops 同一顺序；整份写回 data 时 prepare 能看到 overflow，
    撤销同一机制）。
    op 的 path 用字典的键当身份，不信任值里的内容：值不是字典、缺字段的照样出 add，交给规则判定。"""
    nodes = snapshot_nodes(snapshot)
    edges = snapshot_edges(snapshot)
    adds: list[dict[str, Any]] = []
    rebinds: list[dict[str, Any]] = []
    for node_id, node in nodes.items():
        value = copy.deepcopy(node)
        data = value.get("data") if isinstance(value, dict) else None
        if isinstance(data, dict) and any(_has_ref(data.get(key)) for key in REF_FIELDS):
            original = copy.deepcopy(data)
            for key in REF_FIELDS:
                if key in data:
                    data[key] = _empty_ref(key)
            rebinds.append({"op": "set", "path": ["nodes", node_id, "data"], "value": original})
        adds.append({"op": "add", "path": ["nodes", node_id], "value": value})
    links = [
        {"op": "add", "path": ["edges", edge_id], "value": copy.deepcopy(edge)}
        for edge_id, edge in edges.items()
    ]
    return [*adds, *links, *rebinds]
