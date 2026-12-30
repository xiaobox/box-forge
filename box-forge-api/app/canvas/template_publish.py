"""发布模版的纯函数（第 4 批 spec §5.3 / §5.5，计划 C28 / C32）。

素材 id 有三种出现方式：上传 / 资源库节点的 asset_id、生成节点槽位里的 {"asset": id}
（含 overflow）、字符串里的 @[[ref:asset:id]] 标记。
发布时全部换成示例文件 id，不可用的清掉；模版里不留作者的 id。
"""

from __future__ import annotations

import copy
import hashlib
import json
import re
import uuid
from collections.abc import Iterable, Mapping
from datetime import UTC, datetime
from pathlib import PurePosixPath
from typing import Any

from app.canvas.doc import snapshot_edges, snapshot_nodes
from app.canvas.prompting import MARKER_RE, rewrite_markers
from app.canvas.rules import (
    ASSET_SOURCE_TYPES,
    GENERATE_TYPES,
    REF_LIST_KEYS,
    REF_SINGLE_KEYS,
    asset_ids_in_snapshot,
)

# 失效引用的固定 id：发布时不可用素材、套用时全部附件的 @ 标记都换成它（spec §7.2 / §5.4）
ZERO_ASSET_ID = "00000000-0000-0000-0000-000000000000"
TEMPLATE_KEY_PREFIX = "canvas-templates/"
TEMPLATE_ASSET_PARTS: frozenset[str] = frozenset({"original", "thumb", "card"})
_SUFFIX = re.compile(r"\.[a-z0-9]{1,15}")


def _asset_of(ref: Any) -> str | None:
    if isinstance(ref, Mapping) and isinstance(ref.get("asset"), str):
        return str(ref["asset"])
    return None


def input_asset_ids(snapshot: Mapping[str, Any]) -> list[str]:
    """要公开的输入素材：上传 / 资源库节点的素材与生成节点的附件，按文档里节点顺序、去重。"""
    found: dict[str, None] = {}
    for node in snapshot_nodes(snapshot).values():
        if not isinstance(node, Mapping):
            continue
        data = node.get("data")
        if not isinstance(data, Mapping):
            continue
        node_type = node.get("type")
        if node_type in ASSET_SOURCE_TYPES:
            asset_id = data.get("asset_id")
            if isinstance(asset_id, str):
                found.setdefault(asset_id, None)
            continue
        if node_type not in GENERATE_TYPES:
            continue
        for key in REF_SINGLE_KEYS:
            single = _asset_of(data.get(key))
            if single is not None:
                found.setdefault(single, None)
        for key in REF_LIST_KEYS:
            refs = data.get(key)
            for ref in refs if isinstance(refs, list) else []:
                listed = _asset_of(ref)
                if listed is not None:
                    found.setdefault(listed, None)
    return list(found)


def rewrite_assets(snapshot: Mapping[str, Any], mapping: Mapping[str, str]) -> dict[str, Any]:
    """文档深拷贝，素材 id 按 mapping（作者的素材 id → 示例文件 id）替换；mapping 之外的按不可用
    处理：asset_id 置空（资源库连 from_kind），单个槽位置空，列表槽位去掉，标记换成全零 id。
    标记在整份文档的任何字符串里都换（提示词、便签正文、节点名、Dropdown 选项等）。"""
    out: dict[str, Any] = copy.deepcopy(dict(snapshot)) if isinstance(snapshot, Mapping) else {}
    nodes = out.get("nodes")
    for node in nodes.values() if isinstance(nodes, dict) else []:
        if not isinstance(node, dict) or not isinstance(node.get("data"), dict):
            continue
        data: dict[str, Any] = node["data"]
        node_type = node.get("type")
        if node_type in ASSET_SOURCE_TYPES:
            asset_id = data.get("asset_id")
            if isinstance(asset_id, str):
                if asset_id in mapping:
                    data["asset_id"] = mapping[asset_id]
                else:
                    data["asset_id"] = None
                    if node_type == "library":
                        data["from_kind"] = None
        elif node_type in GENERATE_TYPES:
            for key in REF_SINGLE_KEYS:
                single = _asset_of(data.get(key))
                if single is not None:
                    data[key] = {"asset": mapping[single]} if single in mapping else None
            for key in REF_LIST_KEYS:
                refs = data.get(key)
                if isinstance(refs, list):
                    kept: list[Any] = []
                    for ref in refs:
                        listed = _asset_of(ref)
                        if listed is None:
                            kept.append(ref)
                        elif listed in mapping:
                            kept.append({"asset": mapping[listed]})
                    data[key] = kept

    def replace(match: re.Match[str]) -> str:
        if match.group(1) != "ref:asset":
            return match.group(0)
        return f"@[[ref:asset:{mapping.get(match.group(2), ZERO_ASSET_ID)}]]"

    rewritten: dict[str, Any] = rewrite_markers(out, replace)
    return rewritten


def referenced_template_asset_ids(
    snapshot: Mapping[str, Any], examples: Mapping[str, Any]
) -> set[str]:
    """模版当前用到的示例文件：快照里的 asset_id / {"asset": id}、示例结果、字符串里的标记。"""
    found = set(asset_ids_in_snapshot(snapshot))
    for item in examples.values() if isinstance(examples, Mapping) else []:
        if isinstance(item, Mapping) and isinstance(item.get("asset_id"), str):
            found.add(str(item["asset_id"]))
    stack: list[Any] = [snapshot]
    while stack:
        value = stack.pop()
        if isinstance(value, str):
            found.update(m.group(2) for m in MARKER_RE.finditer(value) if m.group(1) == "ref:asset")
        elif isinstance(value, Mapping):
            stack.extend(value.values())
        elif isinstance(value, list):
            stack.extend(value)
    found.discard(ZERO_ASSET_ID)
    return found


def _cycle_nodes(children: Mapping[str, list[str]]) -> set[str]:
    """能沿连线走回自己的节点。"""
    found: set[str] = set()
    for start in children:
        seen: set[str] = set()
        stack = list(children[start])
        while stack:
            node_id = stack.pop()
            if node_id == start:
                found.add(start)
                break
            if node_id not in seen:
                seen.add(node_id)
                stack.extend(children.get(node_id, []))
    return found


def node_layers(snapshot: Mapping[str, Any]) -> dict[str, int]:
    """层级 = 从该节点沿连线往下游能走的最长步数（没有下游为 0）。

    脏数据成环时，能沿连线走回自己的节点（含自连）一律按 0 算，环外节点照常算到环上为止，
    结果与节点在文档里的顺序无关。"""
    nodes = snapshot_nodes(snapshot)
    children: dict[str, list[str]] = {}
    for link in snapshot_edges(snapshot).values():
        if not isinstance(link, Mapping):
            continue
        source, target = link.get("source"), link.get("target")
        if (
            isinstance(source, str)
            and isinstance(target, str)
            and source in nodes
            and target in nodes
        ):
            children.setdefault(source, []).append(target)
    on_cycle = _cycle_nodes(children)
    layers: dict[str, int] = {}

    def layer(node_id: str) -> int:
        # 不在环上的节点走不回自己，递归必然结束
        if node_id not in layers:
            layers[node_id] = (
                0
                if node_id in on_cycle
                else max((layer(child) + 1 for child in children.get(node_id, [])), default=0)
            )
        return layers[node_id]

    for node_id in nodes:
        layer(node_id)
    return layers


def _timestamp(value: Any) -> float:
    """生成时间：datetime 或 ISO 字符串，无时区按 UTC 算；认不出按 0。"""
    if isinstance(value, datetime):
        moment = value
    elif isinstance(value, str):
        try:
            moment = datetime.fromisoformat(value)
        except ValueError:
            return 0.0
    else:
        return 0.0
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return moment.timestamp()


def pick_cover(
    snapshot: Mapping[str, Any], examples: Mapping[str, Any]
) -> tuple[str | None, str | None]:
    """封面（spec §5.5 / D6）：有视频示例取视频，否则图片；
    同类里层级小 → 生成时间新 → 节点 id 小。"""
    layers = node_layers(snapshot)
    valid = [
        (node_id, item)
        for node_id, item in examples.items()
        if isinstance(item, Mapping) and isinstance(item.get("asset_id"), str)
    ]
    for media in ("video", "image"):
        candidates = [(node_id, item) for node_id, item in valid if item.get("media") == media]
        if candidates:
            _, item = min(
                candidates,
                key=lambda pair: (
                    layers.get(pair[0], 0),
                    -_timestamp(pair[1].get("generated_at")),
                    pair[0],
                ),
            )
            return str(item["asset_id"]), media
    return None, None


def assets_digest(inputs: Iterable[str], results: Mapping[str, str]) -> str:
    """公开范围的摘要（计划 D30）：输入素材集合 + 示例结果（节点 → 源作品），顺序无关。"""
    raw = json.dumps(
        {
            "v": 1,
            "inputs": sorted(set(inputs)),
            "results": sorted([node_id, asset_id] for node_id, asset_id in results.items()),
        },
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def template_asset_key(
    template_id: uuid.UUID, template_asset_id: uuid.UUID, part: str, source_key: str
) -> str:
    """示例文件的存储键：canvas-templates/<模版>/<示例文件>/<original|thumb|card><源后缀>。"""
    if part not in TEMPLATE_ASSET_PARTS:
        raise ValueError(f"unknown template asset part: {part!r}")
    suffix = PurePosixPath(source_key).suffix.lower()
    if not _SUFFIX.fullmatch(suffix):
        suffix = ""
    return f"{TEMPLATE_KEY_PREFIX}{template_id}/{template_asset_id}/{part}{suffix}"


def drop_dangling_asset_markers(snapshot: Mapping[str, Any]) -> dict[str, Any]:
    """编辑器保存（计划 C41）：附件 @ 标记只认文档里还在用的素材，其余一律换成全零 id
    （界面显示「@已失效」，清理任务也不再把那份示例文件当成被引用）。"""
    alive = asset_ids_in_snapshot(snapshot)

    def replace(match: re.Match[str]) -> str:
        if match.group(1) != "ref:asset" or match.group(2) in alive:
            return match.group(0)
        return f"@[[ref:asset:{ZERO_ASSET_ID}]]"

    out: dict[str, Any] = rewrite_markers(dict(snapshot), replace)
    return out
