"""画布模块写入规则（接口约定 §3.2 / §4.2）：服务端权威。

节点九类、名称、各类 data 的字段与取值、Dropdown、上传节点媒体类型不可变、素材归属、
生成节点的引用与视频模式约束；连线规则见 edge_problem。
原因码是前后端契约：前端 lib/rejectionMessages.ts 必须逐个给出中文说明
（tests/test_canvas_reason_contract.py 对拍）。
"""

from __future__ import annotations

import json
import math
import re
import uuid
from collections.abc import Callable, Iterable, Iterator, Mapping
from dataclasses import dataclass, field, replace
from typing import Any

NODE_TYPES: frozenset[str] = frozenset(
    {
        "upload",
        "library",
        "text",
        "dropdown",
        "gen_text",
        "gen_image",
        "gen_video",
        "gen_voice",
        "note",
    }
)
ASSET_SOURCE_TYPES: frozenset[str] = frozenset({"upload", "library"})
GENERATE_TYPES: frozenset[str] = frozenset({"gen_text", "gen_image", "gen_video", "gen_voice"})
# 写入者：客户端提交的一律是 user；system:template 只由服务端在套用模版那一次（与模版编辑器
# 保存校验）使用（第 4 批 spec §7.3 / 画布 spec §4.2）
TEMPLATE_ORIGIN = "system:template"
WRITE_ORIGINS: frozenset[str] = frozenset({"user", TEMPLATE_ORIGIN})
FIXED_OUTPUT: dict[str, str] = {
    "text": "text",
    "dropdown": "text",
    "gen_text": "text",
    "gen_image": "image",
    "gen_video": "video",
    "gen_voice": "audio",
}
ACCEPTS: dict[str, frozenset[str]] = {
    "gen_text": frozenset({"text", "image", "video"}),
    "gen_image": frozenset({"text", "image"}),
    "gen_video": frozenset({"text", "image", "video"}),
    "gen_voice": frozenset({"text"}),
}
VIDEO_MODES: frozenset[str] = frozenset({"t2v", "first", "first_last", "reference", "edit"})
UPLOAD_MEDIA: frozenset[str] = frozenset({"image", "video", "audio"})
LIBRARY_MEDIA: frozenset[str] = frozenset({"image", "video", "audio", "text"})

NODE_NAME_MAX = 30
TEXT_MAX = 30_000
STYLE_MAX = 2_000
ID_MAX = 128
FROM_KIND_MAX = 32
DROPDOWN_MAX_OPTIONS = 50
DROPDOWN_OPTION_MAX = 200
REF_LIST_MAX = 16
OVERFLOW_MAX = 32
TEXT_ORDER_MAX = 200
ASSET_IDS_PER_WRITE_MAX = 1000
# 写入值（value / if_match）自身的嵌套层数上限：路径最多 16 段（schemas.canvas.CanvasOpIn），
# 文档总深度因此不超过 16 + 32，引擎的深拷贝、比较与落库序列化都远离递归上限
VALUE_DEPTH_MAX = 32
# 生成节点 params 按紧凑 JSON（UTF-8）计的体积上限
PARAMS_MAX_BYTES = 16 * 1024
# 节点 / 连线 id：前端生成 12 位随机串；上限对齐运行表的 VARCHAR(32)
ELEMENT_ID = re.compile(r"[A-Za-z0-9_-]{1,32}")

DATA_KEYS: dict[str, frozenset[str]] = {
    "upload": frozenset({"asset_id", "media"}),
    "library": frozenset({"asset_id", "media", "from_kind"}),
    "text": frozenset({"text"}),
    "dropdown": frozenset({"options", "selected"}),
    "note": frozenset({"text"}),
    "gen_text": frozenset({"model_id", "prompt", "text_order", "images"}),
    "gen_image": frozenset({"family_id", "prompt", "params", "text_order", "images"}),
    "gen_video": frozenset(
        {
            "family_id",
            "mode",
            "prompt",
            "params",
            "text_order",
            "first",
            "last",
            "refs",
            "ref_video",
            "edit_video",
            "overflow",
        }
    ),
    "gen_voice": frozenset({"model_id", "text", "text_order", "voice_id", "style", "params"}),
}
# 可选键：缺省与 null 同义。文本生成节点的视频位（spec 2026-10-12 §4.1）——旧前端新建的文本节点
# 没有这个键，必须照收；键名与视频节点的参考视频位相同，按 REF_SINGLE_KEYS 遍历的逻辑自动覆盖到它
OPTIONAL_DATA_KEYS: dict[str, frozenset[str]] = {"gen_text": frozenset({"ref_video"})}
VIDEO_SLOTS_BY_MODE: dict[str, frozenset[str]] = {
    "t2v": frozenset(),
    "first": frozenset({"first"}),
    "first_last": frozenset({"first", "last"}),
    "reference": frozenset({"refs", "ref_video"}),
    "edit": frozenset({"edit_video"}),
}
MODE_IMAGE_CAP: dict[str, int] = {"first": 1, "first_last": 2}
_IMAGE = frozenset({"image"})
_VIDEO = frozenset({"video"})
_TEXT = frozenset({"text"})
_IMAGE_OR_VIDEO = frozenset({"image", "video"})
REF_SINGLE_KEYS: tuple[str, ...] = ("first", "last", "ref_video", "edit_video")
REF_LIST_KEYS: tuple[str, ...] = ("images", "refs", "overflow")

ENGINE_REASONS: frozenset[str] = frozenset({"bad_path", "missing", "exists", "conflict"})
RULE_REASONS: frozenset[str] = frozenset(
    {
        "forbidden",
        "type_locked",
        "bad_node",
        "bad_name",
        "bad_data",
        "too_many_nodes",
        "node_has_edges",
        "asset_not_owned",
        "media_mismatch",
        "media_locked",
        "dropdown_empty_option",
        "dropdown_duplicate_option",
        "dropdown_selected_missing",
        "edge_type_mismatch",
        "bad_ref",
        "ref_not_connected",
        "ref_duplicate",
        "slot_type_mismatch",
        "mode_slot_conflict",
        "bad_edge",
        "self_loop",
        "duplicate_edge",
        "cycle",
        "note_no_edges",
        "no_input",
        "not_accepted",
        "video_no_audio",
        "source_not_ready",
        "video_t2v_no_image",
        "video_mode_no_video",
        "edge_in_use",
        "too_many_images",
        "video_slots_full",
        "video_edit_no_image",
    }
)
REASON_CODES: frozenset[str] = ENGINE_REASONS | RULE_REASONS


@dataclass(frozen=True)
class AssetFact:
    kind: str
    owned: bool


@dataclass(frozen=True)
class WriteContext:
    """一次写入的外部事实：本次 op 里新出现的素材（类型 + 是否归画布归属人所有）、节点上限；
    batch_parked 由 ModuleRules.prepare 按整批 op 填：本批会被写进某个节点 overflow 的
    （节点 id，连线 id）；template_write = 套用模版那一次的整份写入。"""

    assets: Mapping[str, AssetFact] = field(default_factory=dict)
    max_nodes: int = 200
    batch_parked: frozenset[tuple[str, str]] = frozenset()
    # 套用模版那一次的整份写入：模版里「空输入节点 + 原有连线」原样带进来，新加的这些连线与
    # 已有连线的复查同口径，不报 source_not_ready（spec §7.3）；只能与写入者 TEMPLATE_ORIGIN
    # 一起使用，ModuleRules.prepare 守住
    template_write: bool = False


class TooManyAssetRefs(Exception):  # noqa: N818
    """一次写入里引用的不同素材数超过 ASSET_IDS_PER_WRITE_MAX（Task 9 映射为 422，整次
    请求不生效）。不能静默截断：截掉的素材会被当成「原有未变」跳过归属 / 类型核对。"""

    def __init__(self, limit: int) -> None:
        super().__init__(f"asset references in one write exceed the limit of {limit}")
        self.limit = limit


def finite_number(value: Any) -> bool:
    """有限的 int / float（排除 bool）；画布坐标、尺寸共用（doc.thumbnail_of 也用这一份）。"""
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        # 超大 int（如 10**400）转 float 时 math.isfinite 直接抛异常而非返回 False；
        # 这种坐标本就不合法，按"非有限数"处理即可，不能让异常穿出引擎变成 500。
        return False


def _is_uuid(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    try:
        return str(uuid.UUID(value)) == value
    except ValueError:
        return False


def contains_nul(value: Any) -> bool:
    """值里（含嵌套的键和值）有没有 NUL 字符：PostgreSQL 的文本和 JSONB 都存不了它，
    放行会让落库报错。迭代遍历，深层嵌套不会爆栈。"""
    stack: list[Any] = [value]
    while stack:
        current = stack.pop()
        if isinstance(current, str):
            if "\x00" in current:
                return True
        elif isinstance(current, Mapping):
            for key, item in current.items():
                stack.append(key)
                stack.append(item)
        elif isinstance(current, list):
            stack.extend(current)
    return False


def _str(value: Any, max_len: int) -> bool:
    return isinstance(value, str) and len(value) <= max_len and not contains_nul(value)


def value_problem(value: Any, *, start_depth: int = 0) -> str | None:
    """写入值能不能进文档：从 start_depth 起算的嵌套层数不超过 VALUE_DEPTH_MAX、数字都是有限数
    （JSONB 存不了 NaN / Infinity，前端也还原不出超出浮点范围的整数）。节点下的写入按「节点相对
    深度」算（路径上节点以下的段数 + 值自身深度），整节点再加回来时深度不变。迭代遍历，不爆栈。"""
    stack: list[tuple[Any, int]] = [(value, start_depth)]
    while stack:
        current, depth = stack.pop()
        if isinstance(current, (Mapping, list)):
            depth += 1
            if depth > VALUE_DEPTH_MAX:
                return "bad_data"
            children = current.values() if isinstance(current, Mapping) else current
            stack.extend((child, depth) for child in children)
        elif (
            isinstance(current, (int, float))
            and not isinstance(current, bool)
            and not finite_number(current)
        ):
            return "bad_data"
    return None


def _json_size(value: Any) -> int | None:
    """紧凑 JSON 的 UTF-8 字节数；序列化不了（非有限数等）返回 None。"""
    try:
        text = json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    except (TypeError, ValueError):
        return None
    return len(text.encode("utf-8"))


def _params_ok(value: Any) -> bool:
    if not isinstance(value, dict) or contains_nul(value):
        return False
    size = _json_size(value)
    return size is not None and size <= PARAMS_MAX_BYTES


def _opt_str(value: Any, max_len: int) -> bool:
    return value is None or _str(value, max_len)


def valid_name(value: Any, max_len: int) -> bool:
    return (
        isinstance(value, str)
        and value == value.strip()
        and 1 <= len(value) <= max_len
        and not contains_nul(value)
    )


def output_media(node: Any) -> str | None:
    """节点对外输出的媒体类型；上传 / 资源库取所选素材的类型（未选为 None），便签无输出。"""
    if not isinstance(node, Mapping):
        return None
    node_type = node.get("type")
    if not isinstance(node_type, str):
        return None
    if node_type in ASSET_SOURCE_TYPES:
        data = node.get("data")
        media = data.get("media") if isinstance(data, Mapping) else None
        return media if isinstance(media, str) else None
    return FIXED_OUTPUT.get(node_type)


def source_ready(node: Any) -> bool:
    """上传 / 资源库节点是否选好了素材（素材与媒体类型都在）。没选好时新连线是否能连出看它记没
    记媒体类型（_input_problem）。"""
    if not isinstance(node, Mapping):
        return True
    node_type = node.get("type")
    if not isinstance(node_type, str) or node_type not in ASSET_SOURCE_TYPES:
        return True
    data = node.get("data")
    return (
        isinstance(data, Mapping)
        and isinstance(data.get("asset_id"), str)
        and isinstance(data.get("media"), str)
    )


def _iter_refs(data: Mapping[str, Any]) -> Iterator[Any]:
    for key in REF_SINGLE_KEYS:
        ref = data.get(key)
        if ref is not None:
            yield ref
    for key in REF_LIST_KEYS:
        refs = data.get(key)
        if isinstance(refs, list):
            yield from refs


def edge_refs(node: Any) -> set[str]:
    """节点 data 里引用到的连线 id（text_order + 各槽位的 {"edge": …}）。"""
    if not isinstance(node, Mapping) or not isinstance(node.get("data"), Mapping):
        return set()
    data = node["data"]
    found: set[str] = set()
    order = data.get("text_order")
    if isinstance(order, list):
        found.update(e for e in order if isinstance(e, str))
    for ref in _iter_refs(data):
        if isinstance(ref, Mapping) and isinstance(ref.get("edge"), str):
            found.add(ref["edge"])
    return found


def _asset_refs(data: Mapping[str, Any] | None) -> frozenset[str]:
    if not isinstance(data, Mapping):
        return frozenset()
    return frozenset(
        ref["asset"]
        for ref in _iter_refs(data)
        if isinstance(ref, Mapping) and isinstance(ref.get("asset"), str)
    )


def _asset_ids_in_values(values: Iterable[Any]) -> set[str]:
    found: set[str] = set()
    stack = list(values)
    while stack:
        value = stack.pop()
        if isinstance(value, Mapping):
            for key, item in value.items():
                if key in ("asset_id", "asset") and _is_uuid(item):
                    found.add(item)
                else:
                    stack.append(item)
        elif isinstance(value, list):
            stack.extend(value)
    return found


def asset_ids_in_snapshot(snapshot: Any) -> set[str]:
    """快照里引用到的全部素材 id（上传 / 资源库节点的 asset_id、生成节点槽位里的 asset）。"""
    return _asset_ids_in_values([snapshot])


def asset_ids_in_ops(ops: Iterable[Any]) -> set[str]:
    """本次写入里出现的全部素材 id：服务端据此一次查出归属与类型，填进 WriteContext。

    超过 ASSET_IDS_PER_WRITE_MAX 时抛 TooManyAssetRefs 而不是截断——截断会让被切掉
    的素材从"本次写入的事实表"里消失，`_check_ref` 就会把它误判成"节点里原有、
    未变"从而跳过归属 / 类型核对（见 node_problem 对 trusted_assets 的处理）。
    """
    values: list[Any] = []
    for op in ops:
        if not isinstance(op, Mapping):
            continue
        path, value = op.get("path"), op.get("value")
        last_key = path[-1] if isinstance(path, list) and path else None
        if isinstance(last_key, str) and last_key in ("asset_id", "asset") and _is_uuid(value):
            values.append({last_key: value})
        else:
            values.append(value)
    found = _asset_ids_in_values(values)
    if len(found) > ASSET_IDS_PER_WRITE_MAX:
        raise TooManyAssetRefs(ASSET_IDS_PER_WRITE_MAX)
    return found


def _check_ref(
    snapshot: Mapping[str, Any],
    node_id: str,
    ref: Any,
    want: frozenset[str],
    context: WriteContext,
    trusted_assets: frozenset[str],
) -> str | None:
    if not isinstance(ref, Mapping) or len(ref) != 1:
        return "bad_ref"
    if "edge" in ref:
        edge_id = ref["edge"]
        edge = snapshot["edges"].get(edge_id) if isinstance(edge_id, str) else None
        if not isinstance(edge, Mapping) or edge.get("target") != node_id:
            return "ref_not_connected"
        source_id = edge.get("source")
        source = snapshot["nodes"].get(source_id) if isinstance(source_id, str) else None
        if output_media(source) not in want:
            return "slot_type_mismatch"
        return None
    if "asset" in ref:
        asset_id = ref["asset"]
        if not _is_uuid(asset_id):
            return "bad_ref"
        fact = context.assets.get(asset_id)
        if asset_id in trusted_assets:
            # 节点里原有的素材只免归属检查（可能已删除或换了归属，运行前再报）；
            # 这次写入挪动了它（在 op 里出现，事实表里有它）时类型照样核对，否则视频能在一次
            # set data 里从 edit_video / ref_video / overflow 挪进 first / last / refs
            return None if fact is None or fact.kind in want else "slot_type_mismatch"
        if fact is None or not fact.owned:
            return "asset_not_owned"
        return None if fact.kind in want else "slot_type_mismatch"
    return "bad_ref"


def _check_ref_list(
    snapshot: Mapping[str, Any],
    node_id: str,
    refs: Any,
    want: frozenset[str],
    limit: int,
    context: WriteContext,
    trusted: frozenset[str],
) -> str | None:
    if not isinstance(refs, list) or len(refs) > limit:
        return "bad_data"
    for ref in refs:
        reason = _check_ref(snapshot, node_id, ref, want, context, trusted)
        if reason is not None:
            return reason
    return None


def _check_text_order(
    snapshot: Mapping[str, Any], node_id: str, order: Any, context: WriteContext
) -> str | None:
    if not isinstance(order, list) or len(order) > TEXT_ORDER_MAX:
        return "bad_data"
    if not all(isinstance(e, str) for e in order):
        return "bad_data"
    if len(set(order)) != len(order):
        return "ref_duplicate"
    for edge_id in order:
        reason = _check_ref(snapshot, node_id, {"edge": edge_id}, _TEXT, context, frozenset())
        if reason is not None:
            return reason
    return None


def _unique_edge_refs(data: Mapping[str, Any]) -> str | None:
    seen: set[str] = set()
    for ref in _iter_refs(data):
        if isinstance(ref, Mapping) and isinstance(ref.get("edge"), str):
            if ref["edge"] in seen:
                return "ref_duplicate"
            seen.add(ref["edge"])
    return None


def _check_media_source(
    data: Mapping[str, Any],
    before: Mapping[str, Any] | None,
    context: WriteContext,
    *,
    allowed_media: frozenset[str],
    lock_media: bool,
) -> str | None:
    asset_id, media = data["asset_id"], data["media"]
    if media is not None and (not isinstance(media, str) or media not in allowed_media):
        return "bad_data"
    if asset_id is not None and not _is_uuid(asset_id):
        return "bad_data"
    if asset_id is not None and media is None:
        return "bad_data"
    before_asset_id = before.get("asset_id") if before else None
    before_media = before.get("media") if before else None
    if lock_media and before_media is not None and media != before_media:
        return "media_locked"
    if asset_id is not None and asset_id == before_asset_id and media != before_media:
        # 素材没换（asset_id 跟写入前一致），它的真实类型不会变；media 却跟写入前
        # 不同，不用查素材表也知道是假的——不然只改 media、不碰 asset_id 就能绕过
        # 下面"新写入才核对类型"的检查。
        return "media_mismatch"
    if asset_id is not None and asset_id != before_asset_id:
        fact = context.assets.get(asset_id)
        if fact is None or not fact.owned:
            return "asset_not_owned"
        if fact.kind != media:
            return "media_mismatch"
    return None


def _check_upload(
    snapshot: Mapping[str, Any],
    node_id: str,
    data: Mapping[str, Any],
    before: Mapping[str, Any] | None,
    context: WriteContext,
) -> str | None:
    return _check_media_source(data, before, context, allowed_media=UPLOAD_MEDIA, lock_media=True)


def _check_library(
    snapshot: Mapping[str, Any],
    node_id: str,
    data: Mapping[str, Any],
    before: Mapping[str, Any] | None,
    context: WriteContext,
) -> str | None:
    if not _opt_str(data["from_kind"], FROM_KIND_MAX):
        return "bad_data"
    return _check_media_source(data, before, context, allowed_media=LIBRARY_MEDIA, lock_media=False)


def _check_plain_text(
    snapshot: Mapping[str, Any],
    node_id: str,
    data: Mapping[str, Any],
    before: Mapping[str, Any] | None,
    context: WriteContext,
) -> str | None:
    return None if _str(data["text"], TEXT_MAX) else "bad_data"


def _check_dropdown(
    snapshot: Mapping[str, Any],
    node_id: str,
    data: Mapping[str, Any],
    before: Mapping[str, Any] | None,
    context: WriteContext,
) -> str | None:
    options, selected = data["options"], data["selected"]
    if not isinstance(options, list) or len(options) > DROPDOWN_MAX_OPTIONS:
        return "bad_data"
    seen: set[str] = set()
    for option in options:
        if not _str(option, DROPDOWN_OPTION_MAX):
            return "bad_data"
        if option.strip() == "":
            return "dropdown_empty_option"
        if option != option.strip():
            return "bad_data"
        if option in seen:
            return "dropdown_duplicate_option"
        seen.add(option)
    if selected is not None:
        if not isinstance(selected, str):
            return "bad_data"
        if selected not in seen:
            return "dropdown_selected_missing"
    return None


def _check_gen_text(
    snapshot: Mapping[str, Any],
    node_id: str,
    data: Mapping[str, Any],
    before: Mapping[str, Any] | None,
    context: WriteContext,
) -> str | None:
    if not _opt_str(data["model_id"], ID_MAX) or not _str(data["prompt"], TEXT_MAX):
        return "bad_data"
    trusted = _asset_refs(before)
    reason = _check_text_order(snapshot, node_id, data["text_order"], context) or _check_ref_list(
        snapshot, node_id, data["images"], _IMAGE, REF_LIST_MAX, context, trusted
    )
    if reason is not None:
        return reason
    video = data.get("ref_video")
    if video is not None:
        reason = _check_ref(snapshot, node_id, video, _VIDEO, context, trusted)
        if reason is not None:
            return reason
    return _unique_edge_refs(data)


def _check_gen_image(
    snapshot: Mapping[str, Any],
    node_id: str,
    data: Mapping[str, Any],
    before: Mapping[str, Any] | None,
    context: WriteContext,
) -> str | None:
    if (
        not _opt_str(data["family_id"], ID_MAX)
        or not _str(data["prompt"], TEXT_MAX)
        or not _params_ok(data["params"])
    ):
        return "bad_data"
    return (
        _check_text_order(snapshot, node_id, data["text_order"], context)
        or _check_ref_list(
            snapshot, node_id, data["images"], _IMAGE, REF_LIST_MAX, context, _asset_refs(before)
        )
        or _unique_edge_refs(data)
    )


def _check_gen_video(
    snapshot: Mapping[str, Any],
    node_id: str,
    data: Mapping[str, Any],
    before: Mapping[str, Any] | None,
    context: WriteContext,
) -> str | None:
    mode = data["mode"]
    if (
        not isinstance(mode, str)
        or mode not in VIDEO_MODES
        or not _opt_str(data["family_id"], ID_MAX)
        or not _str(data["prompt"], TEXT_MAX)
        or not _params_ok(data["params"])
    ):
        return "bad_data"
    reason = _check_text_order(snapshot, node_id, data["text_order"], context)
    if reason is not None:
        return reason
    trusted = _asset_refs(before)
    single_slots = (
        ("first", _IMAGE),
        ("last", _IMAGE),
        ("ref_video", _VIDEO),
        ("edit_video", _VIDEO),
    )
    for key, want in single_slots:
        if data[key] is not None:
            reason = _check_ref(snapshot, node_id, data[key], want, context, trusted)
            if reason is not None:
                return reason
    reason = _check_ref_list(
        snapshot, node_id, data["refs"], _IMAGE, REF_LIST_MAX, context, trusted
    ) or _check_ref_list(
        snapshot, node_id, data["overflow"], _IMAGE_OR_VIDEO, OVERFLOW_MAX, context, trusted
    )
    if reason is not None:
        return reason
    reason = _unique_edge_refs(data)
    if reason is not None:
        return reason
    allowed = VIDEO_SLOTS_BY_MODE[mode]
    for slot in ("first", "last", "refs", "ref_video", "edit_video"):
        filled = bool(data[slot]) if slot == "refs" else data[slot] is not None
        if filled and slot not in allowed:
            return "mode_slot_conflict"
    return None


def _check_gen_voice(
    snapshot: Mapping[str, Any],
    node_id: str,
    data: Mapping[str, Any],
    before: Mapping[str, Any] | None,
    context: WriteContext,
) -> str | None:
    if (
        not _opt_str(data["model_id"], ID_MAX)
        or not _str(data["text"], TEXT_MAX)
        or not _opt_str(data["voice_id"], ID_MAX)
        or not _opt_str(data["style"], STYLE_MAX)
        or not _params_ok(data["params"])
    ):
        return "bad_data"
    return _check_text_order(snapshot, node_id, data["text_order"], context)


DataCheck = Callable[
    [Mapping[str, Any], str, Mapping[str, Any], Mapping[str, Any] | None, WriteContext], str | None
]

_DATA_CHECKS: dict[str, DataCheck] = {
    "upload": _check_upload,
    "library": _check_library,
    "text": _check_plain_text,
    "note": _check_plain_text,
    "dropdown": _check_dropdown,
    "gen_text": _check_gen_text,
    "gen_image": _check_gen_image,
    "gen_video": _check_gen_video,
    "gen_voice": _check_gen_voice,
}
_NODE_REQUIRED = frozenset({"type", "x", "y", "name", "data"})
_NODE_ALLOWED = _NODE_REQUIRED | {"w", "h"}


def _data_keys_ok(node_type: str, data: Mapping[str, Any]) -> bool:
    """必有键一个不少、多出来的只能是这类节点的可选键。"""
    keys = set(data)
    required = DATA_KEYS[node_type]
    return required <= keys <= required | OPTIONAL_DATA_KEYS.get(node_type, frozenset())


def node_problem(
    snapshot: Mapping[str, Any],
    node_id: str,
    node: Any,
    before: Any,
    context: WriteContext,
) -> str | None:
    """整节点校验；before 是写入前的同一节点（新增为 None），据此判断素材是否新写入、
    媒体是否被改。"""
    if not isinstance(node, Mapping):
        return "bad_node"
    keys = set(node)
    if not _NODE_REQUIRED <= keys or not keys <= _NODE_ALLOWED:
        return "bad_node"
    node_type = node["type"]
    if not isinstance(node_type, str) or node_type not in NODE_TYPES:
        return "bad_node"
    if not (finite_number(node["x"]) and finite_number(node["y"])):
        return "bad_node"
    for key in ("w", "h"):
        if key in node and not (finite_number(node[key]) and node[key] > 0):
            return "bad_node"
    if not valid_name(node["name"], NODE_NAME_MAX):
        return "bad_name"
    data = node["data"]
    if not isinstance(data, Mapping) or not _data_keys_ok(node_type, data):
        return "bad_data"
    before_data = (
        before.get("data")
        if isinstance(before, Mapping) and before.get("type") == node_type
        else None
    )
    return _DATA_CHECKS[node_type](snapshot, node_id, data, before_data, context)


def _accepted_inputs(node: Mapping[str, Any]) -> frozenset[str]:
    """节点可接收的上游媒体类型；非生成节点（含 type 不是字符串的脏数据）为空集。"""
    node_type = node.get("type")
    return ACCEPTS.get(node_type, frozenset()) if isinstance(node_type, str) else frozenset()


def _reaches(edges: Mapping[str, Any], *, start: str, goal: str, skip: str) -> bool:
    """从 start 沿连线能否走到 goal（迭代，200 个节点的长链也不会爆栈）。"""
    adjacency: dict[str, list[str]] = {}
    for edge_id, edge in edges.items():
        if edge_id == skip or not isinstance(edge, Mapping):
            continue
        source, target = edge.get("source"), edge.get("target")
        if isinstance(source, str) and isinstance(target, str):
            adjacency.setdefault(source, []).append(target)
    seen: set[str] = set()
    stack = [start]
    while stack:
        current = stack.pop()
        if current == goal:
            return True
        if current in seen:
            continue
        seen.add(current)
        stack.extend(adjacency.get(current, ()))
    return False


def parked_edges(data: Any) -> set[str]:
    """放进 overflow（「放不下的素材」）的连线：不占槽位，也不受当前模式的收件规则约束。"""
    if not isinstance(data, Mapping):
        return set()
    overflow = data.get("overflow")
    if not isinstance(overflow, list):
        return set()
    return {
        ref["edge"]
        for ref in overflow
        if isinstance(ref, Mapping) and isinstance(ref.get("edge"), str)
    }


def _incoming(
    snapshot: Mapping[str, Any], node_id: str, *, skip: str | None = None
) -> Iterator[tuple[str, Mapping[str, Any]]]:
    nodes = snapshot["nodes"]
    for edge_id, edge in snapshot["edges"].items():
        if edge_id == skip or not isinstance(edge, Mapping) or edge.get("target") != node_id:
            continue
        source_id = edge.get("source")
        source = nodes.get(source_id) if isinstance(source_id, str) else None
        if isinstance(source, Mapping):
            yield edge_id, source


def _asset_ref_count(
    data: Mapping[str, Any], single: tuple[str, ...], lists: tuple[str, ...]
) -> int:
    count = sum(1 for key in single if isinstance(data.get(key), Mapping) and "asset" in data[key])
    for key in lists:
        refs = data.get(key)
        if isinstance(refs, list):
            count += sum(1 for ref in refs if isinstance(ref, Mapping) and "asset" in ref)
    return count


# 各媒体在节点 data 里放本机附件的槽位：(单个型, 列表型)
_ATTACHMENT_SLOTS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "image": (("first", "last"), ("images", "refs")),
    "video": (("ref_video", "edit_video"), ()),
}


def _media_in_use(
    snapshot: Mapping[str, Any],
    node_id: str,
    node: Any,
    media: str,
    *,
    skip: str | None = None,
    also_parked: frozenset[str] = frozenset(),
) -> int:
    """节点当前占用的某类媒体：未放进 overflow 的该类连线 + 槽位里的本机附件。
    skip = 不算的连线；also_parked = 按已放进 overflow 算的连线（同批稍后才写进 overflow）。"""
    data = node.get("data") if isinstance(node, Mapping) else None
    if not isinstance(data, Mapping):
        return 0
    parked = parked_edges(data) | also_parked
    edges = sum(
        1
        for edge_id, source in _incoming(snapshot, node_id, skip=skip)
        if edge_id not in parked and output_media(source) == media
    )
    single, lists = _ATTACHMENT_SLOTS[media]
    return edges + _asset_ref_count(data, single, lists)


def images_in_use(
    snapshot: Mapping[str, Any], node_id: str, node: Any, *, skip: str | None = None
) -> int:
    """节点当前占用的图片：未放进 overflow 的图片连线 + 槽位里的本机附件（skip = 不算的连线）。"""
    return _media_in_use(snapshot, node_id, node, "image", skip=skip)


def videos_in_use(
    snapshot: Mapping[str, Any], node_id: str, node: Any, *, skip: str | None = None
) -> int:
    """节点当前占用的视频：未放进 overflow 的视频连线 + 槽位里的本机附件（skip = 不算的连线）。"""
    return _media_in_use(snapshot, node_id, node, "video", skip=skip)


def overflow_writes(ops: Iterable[Any]) -> frozenset[tuple[str, str]]:
    """一批 op 里会被写进节点 overflow 的连线：（节点 id，连线 id）。只认
    ["nodes", id, "data", "overflow"] 与 ["nodes", id, "data"] 整份写入（add / set）；
    载荷未经校验，形状不对的一律跳过。"""
    found: set[tuple[str, str]] = set()
    for op in ops:
        if not isinstance(op, Mapping) or op.get("op") not in ("add", "set"):
            continue
        path = op.get("path")
        if not (
            isinstance(path, list)
            and len(path) in (3, 4)
            and path[0] == "nodes"
            and isinstance(path[1], str)
            and path[2] == "data"
        ):
            continue
        value = op.get("value")
        if len(path) == 4:
            if path[3] != "overflow":
                continue
            data: Any = {"overflow": value}
        else:
            data = value
        found.update((path[1], edge_id) for edge_id in parked_edges(data))
    return frozenset(found)


def _input_problem(
    source: Mapping[str, Any],
    target: Mapping[str, Any],
    *,
    parked: bool = False,
    require_ready: bool = True,
) -> str | None:
    """target 收不收 source 的输出：连线表 + 视频节点按模式的静态规则（spec §4.2）。
    新连线、来源换素材后的出边复查、视频改模式后的入边复查共用这一份；parked = 这条连线放在
    「放不下的素材」里，只按连线表判断、不受当前模式约束；require_ready = 新连线要求来源能连出：
    上传 / 资源库没选素材、媒体类型也未知时拒（source_not_ready，第 1 批口径）；记着媒体类型的
    空节点（套用模版带来的、清空素材保留类型的）按记下的类型判断（第 4 批 spec §7.3 第 2 条，
    2026-10-06 执行时订正）。已有连线的复查不要求，媒体类型未知时由连线表拒（not_accepted）。"""
    accepted = _accepted_inputs(target)
    if not accepted:
        return "no_input"
    media = output_media(source)
    if require_ready and media is None and not source_ready(source):
        return "source_not_ready"
    if media not in accepted:
        if target.get("type") == "gen_video" and media == "audio":
            return "video_no_audio"
        return "not_accepted"
    if target.get("type") == "gen_video" and not parked:
        target_data = target.get("data")
        mode = target_data.get("mode") if isinstance(target_data, Mapping) else None
        if media == "image" and mode == "t2v":
            return "video_t2v_no_image"
        if media == "image" and mode == "edit":
            return "video_edit_no_image"
        if media == "video" and mode not in ("reference", "edit"):
            return "video_mode_no_video"
    return None


def edge_problem(
    snapshot: Mapping[str, Any],
    edge_id: str,
    edge: Any,
    *,
    batch_parked: frozenset[tuple[str, str]] = frozenset(),
    unready_ok: bool = False,
) -> str | None:
    """新连线合不合法；顺序决定前端提示哪一条原因（spec §4.2）。
    batch_parked = 本批稍后会写进视频节点 overflow 的（节点，连线）：撤销时逆操作先加回连线、
    再恢复 overflow 引用，这样的连线按「已放进放不下的素材」判断，豁免模式类原因码与容量，
    其余照旧；后面那条 overflow 写入仍按原规则校验。
    unready_ok = 套用模版的整份写入（WriteContext.template_write）：与已有连线的复查同口径，不报
    source_not_ready，媒体类型未知的来源由连线表拒。"""
    if not isinstance(edge, Mapping) or set(edge) != {"source", "target"}:
        return "bad_edge"
    source_id, target_id = edge["source"], edge["target"]
    if not isinstance(source_id, str) or not isinstance(target_id, str):
        return "bad_edge"
    nodes = snapshot["nodes"]
    source, target = nodes.get(source_id), nodes.get(target_id)
    if not isinstance(source, Mapping) or not isinstance(target, Mapping):
        return "bad_edge"
    if source_id == target_id:
        return "self_loop"
    if source.get("type") == "note" or target.get("type") == "note":
        return "note_no_edges"
    # overflow 只有视频生成节点有；别的节点即使本批被写了 overflow，那条写入也会被拒
    later = (
        frozenset(e for n, e in batch_parked if n == target_id)
        if target.get("type") == "gen_video"
        else frozenset()
    )
    reason = _input_problem(source, target, parked=edge_id in later, require_ready=not unready_ok)
    if reason is not None:
        return reason
    for other_id, other in snapshot["edges"].items():
        if (
            other_id != edge_id
            and isinstance(other, Mapping)
            and other.get("source") == source_id
            and other.get("target") == target_id
        ):
            return "duplicate_edge"
    if _reaches(snapshot["edges"], start=target_id, goal=source_id, skip=edge_id):
        return "cycle"
    if edge_id in later:
        return None
    return _capacity_problem(snapshot, edge_id, source, target_id, target, later)


def _capacity_problem(
    snapshot: Mapping[str, Any],
    edge_id: str,
    source: Mapping[str, Any],
    target_id: str,
    target: Mapping[str, Any],
    later: frozenset[str],
) -> str | None:
    """新连线占不占得下：首帧 / 首尾帧按模式容量，其余图片按 16 张；视频（视频节点与文本生成节点）
    只能有一段。later = 本批稍后会放进 overflow 的连线，按已放进算、不占位置。"""
    media = output_media(source)
    target_type = target.get("type")
    data = target.get("data")
    mode = data.get("mode") if isinstance(data, Mapping) else None
    if media == "image" and target_type in ("gen_text", "gen_image", "gen_video"):
        in_use = _media_in_use(
            snapshot, target_id, target, "image", skip=edge_id, also_parked=later
        )
        cap = (
            MODE_IMAGE_CAP.get(mode)
            if target_type == "gen_video" and isinstance(mode, str)
            else None
        )
        if cap is not None and in_use >= cap:
            return "video_slots_full"
        if in_use >= REF_LIST_MAX:
            return "too_many_images"
    if media == "video" and target_type in ("gen_video", "gen_text"):
        videos = _media_in_use(
            snapshot, target_id, target, "video", skip=edge_id, also_parked=later
        )
        if videos >= 1:
            return "video_slots_full"
    return None


def _video_mode_changed(before: Any, node: Any) -> bool:
    if not (isinstance(before, Mapping) and isinstance(node, Mapping)):
        return False
    if node.get("type") != "gen_video" or before.get("type") != "gen_video":
        return False
    before_data, data = before.get("data"), node.get("data")
    if not (isinstance(before_data, Mapping) and isinstance(data, Mapping)):
        return False
    return bool(before_data.get("mode") != data.get("mode"))


# 出边复查时，连线表层面的不收统一报「换的素材下游不收」
_OUTGOING_REASONS: dict[str, str] = {
    "no_input": "edge_type_mismatch",
    "not_accepted": "edge_type_mismatch",
}


class ModuleRules:
    """注入 apply_ops 的本模块规则。"""

    roots: frozenset[str] = frozenset({"nodes", "edges"})

    def prepare(self, ops: list[Any], context: Any, *, origin: str) -> Any:
        """把本批会写进 overflow 的连线记进上下文：撤销的逆操作在同一次写入里先加回连线、
        再恢复 overflow 引用，加回连线时要按「已放进放不下的素材」判断（C5）。
        template_write 只能配写入者 TEMPLATE_ORIGIN：配错是服务端编程错误，直接抛出。"""
        if not isinstance(context, WriteContext):
            return context
        if context.template_write and origin != TEMPLATE_ORIGIN:
            raise ValueError(f"template_write requires origin {TEMPLATE_ORIGIN!r}, got {origin!r}")
        parked = overflow_writes(ops)
        return replace(context, batch_parked=parked) if parked else context

    def permission(self, op: dict[str, Any], path: list[Any], *, origin: str) -> str | None:
        if origin not in WRITE_ORIGINS:
            return "forbidden"
        # 节点 / 连线 id 进 canvas_node_runs.node_id、canvas_runs.target_node_id（VARCHAR(32)）
        if not ELEMENT_ID.fullmatch(path[1]):
            return "bad_path"
        if path[0] == "edges":
            if len(path) != 2 or op.get("op") == "set":
                return "forbidden"
        elif len(path) >= 3 and path[2] == "type":
            return "type_locked"
        # 在引擎深拷贝、比较、落地之前拦下：过深的值在工作线程里深拷贝会栈溢出，NaN / Infinity
        # 落库时 JSONB 报错——都会变成 500，卡在临界深度的甚至让这张画布之后再也写不进去。
        # 节点下的写入按节点相对深度算：["nodes", id, "data", "params", k] 的值从第 3 层起算，
        # 这样子键上写满的值整节点删掉再加回（撤销、复制）时深度一致，不会被拒后反复失败
        base_depth = len(path) - 2 if path[0] == "nodes" else 0
        for key in ("value", "if_match"):
            if key in op:
                reason = value_problem(op[key], start_depth=base_depth)
                if reason is not None:
                    return reason
        return None

    def check(
        self,
        working: dict[str, Any],
        path: list[Any],
        op: dict[str, Any],
        *,
        before: Any,
        context: WriteContext,
    ) -> str | None:
        if path[0] == "nodes":
            return self._after_node_write(working, path[1], before, context)
        return self._after_edge_write(working, path[1], before, context)

    def _after_node_write(
        self, working: dict[str, Any], node_id: str, before: Any, context: WriteContext
    ) -> str | None:
        nodes, edges = working["nodes"], working["edges"]
        # 按键是否还在判断删除，而不是看值是否为 None：否则 add / set 一个 null 节点会被
        # 当成「删除」放行，文档里留下 null
        if node_id not in nodes:
            touching = any(
                isinstance(e, Mapping) and node_id in (e.get("source"), e.get("target"))
                for e in edges.values()
            )
            return "node_has_edges" if touching else None
        node = nodes[node_id]
        if before is None and len(nodes) > context.max_nodes:
            return "too_many_nodes"
        if (
            isinstance(before, Mapping)
            and isinstance(node, Mapping)
            and before.get("type") != node.get("type")
        ):
            return "type_locked"
        reason = node_problem(working, node_id, node, before, context)
        if reason is not None:
            return reason
        if _video_mode_changed(before, node):
            reason = self._incoming_still_valid(working, node_id, node)
            if reason is not None:
                return reason
        if isinstance(before, Mapping) and (
            output_media(before) != output_media(node) or source_ready(before) != source_ready(node)
        ):
            return self._outgoing_still_valid(working, node_id, node, context)
        return None

    def _incoming_still_valid(
        self, working: dict[str, Any], node_id: str, node: Mapping[str, Any]
    ) -> str | None:
        """视频节点改模式后：连入的连线按新模式复查（放进 overflow 的豁免模式规则），
        占用不能超过新模式的容量（spec §6.4 模式切换，C5）。"""
        data = node["data"]
        parked = parked_edges(data)
        for edge_id, source in _incoming(working, node_id):
            reason = _input_problem(source, node, parked=edge_id in parked, require_ready=False)
            if reason is not None:
                return reason
        cap = MODE_IMAGE_CAP.get(data.get("mode"))
        if cap is not None and images_in_use(working, node_id, node) > cap:
            return "video_slots_full"
        if videos_in_use(working, node_id, node) > 1:
            return "video_slots_full"
        return None

    def _outgoing_still_valid(
        self, working: dict[str, Any], node_id: str, node: Mapping[str, Any], context: WriteContext
    ) -> str | None:
        """来源换了素材（输出类型或就绪状态变了）后，每条出边按新连线的规则复查，但不因来源没选
        素材而拒（第 4 批 spec §7.3，2026-10-06 订正：连线类型按来源节点记的媒体类型判断，与新
        连线同口径；媒体类型也清空时连线表不收，得 edge_type_mismatch）；视频节点的专门规则
        （不收音频、按模式）沿用 edge_problem 的原因码，提示同一件事；放进目标 overflow 的连线
        与改模式复查一样豁免模式类原因码（C5）。"""
        for edge_id, edge in working["edges"].items():
            if not isinstance(edge, Mapping) or edge.get("source") != node_id:
                continue
            target_id = edge.get("target")
            if not isinstance(target_id, str):
                continue
            target = working["nodes"].get(target_id)
            if not isinstance(target, Mapping):
                continue
            parked = edge_id in parked_edges(target.get("data"))
            reason = _input_problem(node, target, parked=parked, require_ready=False)
            if reason is not None:
                return _OUTGOING_REASONS.get(reason, reason)
            reason = node_problem(working, target_id, target, target, context)
            if reason is not None:
                return reason
        return None

    def _after_edge_write(
        self, working: dict[str, Any], edge_id: str, before: Any, context: WriteContext
    ) -> str | None:
        edges = working["edges"]
        if edge_id not in edges:
            target_id = before.get("target") if isinstance(before, Mapping) else None
            target = working["nodes"].get(target_id) if isinstance(target_id, str) else None
            return "edge_in_use" if edge_id in edge_refs(target) else None
        return edge_problem(
            working,
            edge_id,
            edges[edge_id],
            batch_parked=context.batch_parked,
            unready_ok=context.template_write,
        )


MODULE_RULES = ModuleRules()
