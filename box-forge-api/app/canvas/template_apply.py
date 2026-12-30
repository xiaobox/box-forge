"""套用模版的变换（第 4 批 spec §7.2 / T-4 / T-5，计划 C31）。

纯函数：「通过模版新建画布」与「在空白画布应用模版」共用。保留输入素材、流程与配置，清空文字输入与结果；
节点与连线 id 全部换新（同一张空白画布反复「应用 → 全删 → 再应用」时，旧 id 的运行记录不会被
当成这些节点的上次结果）；输入素材和 @ 引用按本次复制映射带入，新画布文档里不出现任何示例文件 id。
"""

from __future__ import annotations

import copy
import re
import secrets
from collections.abc import Callable, Mapping
from typing import Any

from app.canvas.doc import empty_snapshot, snapshot_edges, snapshot_nodes, snapshot_to_add_ops
from app.canvas.ops import apply_ops
from app.canvas.prompting import rewrite_markers
from app.canvas.rules import (
    GENERATE_TYPES,
    MODULE_RULES,
    REF_LIST_KEYS,
    REF_SINGLE_KEYS,
    TEMPLATE_ORIGIN,
    AssetFact,
    WriteContext,
)
from app.canvas.template_errors import TemplateBroken, TemplateTooLarge
from app.canvas.template_publish import ZERO_ASSET_ID

_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"


def new_element_id() -> str:
    """节点 / 连线 id：12 位小写字母数字，与前端 lib/ids.ts 同形。"""
    return "".join(secrets.choice(_ALPHABET) for _ in range(12))


def _edge_ref(
    ref: Any, edge_ids: Mapping[str, str], asset_ids: Mapping[str, str]
) -> dict[str, str] | None:
    """连线与附件按映射换新；没有映射的引用失效。"""
    if isinstance(ref, Mapping) and isinstance(ref.get("edge"), str) and ref["edge"] in edge_ids:
        return {"edge": edge_ids[ref["edge"]]}
    if isinstance(ref, Mapping) and isinstance(ref.get("asset"), str):
        mapped = asset_ids.get(ref["asset"])
        if mapped is not None:
            return {"asset": mapped}
    return None


def _marker_remapper(
    node_ids: Mapping[str, str], edge_ids: Mapping[str, str], asset_ids: Mapping[str, str]
) -> Callable[[re.Match[str]], str]:
    """节点 / 连线标记换新 id（找不到的原样留下），附件按复制映射替换，无映射的标记失效。"""

    def replace(match: re.Match[str]) -> str:
        kind, target = match.group(1), match.group(2)
        if kind == "node":
            return f"@[[node:{node_ids[target]}]]" if target in node_ids else match.group(0)
        if kind == "ref:edge":
            return f"@[[ref:edge:{edge_ids[target]}]]" if target in edge_ids else match.group(0)
        return f"@[[ref:asset:{asset_ids.get(target, ZERO_ASSET_ID)}]]"

    return replace


def _cleared(
    node_type: str,
    data: dict[str, Any],
    edge_ids: Mapping[str, str],
    asset_ids: Mapping[str, str],
) -> dict[str, Any]:
    if node_type == "upload":
        data["asset_id"] = asset_ids.get(str(data.get("asset_id")))
    elif node_type == "library":
        data["asset_id"] = asset_ids.get(str(data.get("asset_id")))
        data["from_kind"] = None
    elif node_type == "text":
        data["text"] = ""
    elif node_type == "dropdown":
        data["selected"] = None
    elif node_type == "gen_voice":
        data["text"] = ""
    if node_type not in GENERATE_TYPES:
        return data
    order = data.get("text_order")
    if isinstance(order, list):
        data["text_order"] = [edge_ids[e] for e in order if isinstance(e, str) and e in edge_ids]
    for key in REF_SINGLE_KEYS:
        if key in data:
            data[key] = _edge_ref(data[key], edge_ids, asset_ids)
    for key in REF_LIST_KEYS:
        refs = data.get(key)
        if isinstance(refs, list):
            data[key] = [
                m for m in (_edge_ref(r, edge_ids, asset_ids) for r in refs) if m is not None
            ]
    return data


def template_to_canvas_snapshot(
    snapshot: Mapping[str, Any],
    *,
    new_id: Callable[[], str] = new_element_id,
    asset_ids: Mapping[str, str] | None = None,
) -> dict[str, Any]:
    """spec §7.2 表：输入素材按映射带入（上传 / 资源库保留媒体类型）；
    Dropdown 留选项清选中，便签保留；
    生成节点保留模型 / 模式 / 参数 / 提示词 / 槽位绑定，附件按映射保留角色与位置、
    语音清朗读正文；结果与运行状态不带（新 id 碰不到旧记录）。任何文本字段里的 @ 标记（提示词、
    便签正文、节点名、Dropdown 选项等）：节点 / 连线换新 id，附件按映射换新，未映射的换成全零 id。
    值不是字典的脏节点原样带过（换新 id），交给写入规则拒绝，build_canvas_snapshot 整次不做。"""
    asset_ids = asset_ids or {}
    nodes = snapshot_nodes(snapshot)
    edges = snapshot_edges(snapshot)
    node_ids = {old: new_id() for old in nodes}
    edge_ids: dict[str, str] = {}
    out_edges: dict[str, Any] = {}
    for old, link in edges.items():
        if not isinstance(link, Mapping):
            continue
        source, target = link.get("source"), link.get("target")
        if isinstance(source, str) and isinstance(target, str):
            if source in node_ids and target in node_ids:
                edge_ids[old] = new_id()
                out_edges[edge_ids[old]] = {"source": node_ids[source], "target": node_ids[target]}
    out_nodes: dict[str, Any] = {}
    for old, raw in nodes.items():
        item = copy.deepcopy(raw)
        if isinstance(item, dict) and isinstance(item.get("data"), dict):
            item["data"] = _cleared(str(item.get("type")), item["data"], edge_ids, asset_ids)
        out_nodes[node_ids[old]] = item
    out: dict[str, Any] = rewrite_markers(
        {"nodes": out_nodes, "edges": out_edges}, _marker_remapper(node_ids, edge_ids, asset_ids)
    )
    return out


def build_canvas_snapshot(
    template_snapshot: Mapping[str, Any],
    *,
    max_nodes: int,
    new_id: Callable[[], str] = new_element_id,
    asset_ids: Mapping[str, str] | None = None,
    assets: Mapping[str, AssetFact] | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """变换后以写入者 system:template 写进空文档：返回（新文档，落地的写入）。

    节点超过上限抛 TemplateTooLarge（画布不变）；写入规则有任何一条拒绝抛 TemplateBroken——
    不写半份（计划 D32）。"""
    count = len(snapshot_nodes(template_snapshot))
    if count > max_nodes:
        raise TemplateTooLarge(count, max_nodes)
    target = template_to_canvas_snapshot(template_snapshot, new_id=new_id, asset_ids=asset_ids)
    result = apply_ops(
        empty_snapshot(),
        snapshot_to_add_ops(target),
        origin=TEMPLATE_ORIGIN,
        rules=MODULE_RULES,
        context=WriteContext(max_nodes=max_nodes, template_write=True, assets=assets or {}),
    )
    if result.rejected:
        raise TemplateBroken([(r.index, r.reason) for r in result.rejected])
    return result.snapshot, result.applied
