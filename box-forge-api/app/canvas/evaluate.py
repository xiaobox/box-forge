"""节点评估（计划 Task 8 评估规则 1–10）：按当前文档，这个生成节点能不能生成、会发什么、指纹是多少、
结果是否过期。纯函数，数据全部来自 EvalContext；运行前检查、执行器、状态投影共用这一份。

输入只认 data 里的槽位（images / first / last / refs / ref_video / edit_video）与 text_order：
写入规则逐条校验，一批里后面的写入被拒时可能留下没放进任何位置的连线——它们不当输入，
逐条报出来（媒体连线与文本连线同一处理；写入规则只在新连线、改模式时查容量，这里按实际占用
再查一遍）。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

from app.canvas.context import EvalContext
from app.canvas.evaluate_video import duration_check, text_video_check, video_checks
from app.canvas.fingerprint import fingerprint as make_fingerprint
from app.canvas.fingerprint import text_sha256
from app.canvas.model_catalog import (
    MODE_LABEL,
    ResolvedModel,
    image_capacity,
    resolve_node_model,
)
from app.canvas.params import (
    ImageFormValues,
    VideoFormValues,
    image_form_values,
    invalid_param_keys,
    seed_problem,
    video_form_values,
    voice_request_params,
)
from app.canvas.problems import Problem, builder_problem, problem
from app.canvas.prompting import (
    UpstreamText,
    assemble_prompt,
    image_ref_labels,
    resolve_markers,
    voice_text,
)
from app.canvas.request_builder import (
    MULTI_SHOT_PLACEHOLDER,
    CanvasRequest,
    ImageRequestInput,
    VideoMedia,
    VideoRequestInput,
    build_image_request,
    build_text_request,
    build_video_request,
    build_voice_request,
    image_request_guard,
    slot_ordered_inputs,
)
from app.canvas.rules import ACCEPTS, ASSET_SOURCE_TYPES, edge_refs, output_media
from app.canvas.slot_refs import DURATION_UNKNOWN as DURATION_UNKNOWN
from app.canvas.slot_refs import slot_refs as _slot_refs
from app.providers.ucloud.qwen_image import QWEN_IMAGE_3_IDS

_ROLES: dict[str, tuple[str, ...]] = {
    "gen_text": ("images", "ref_video"),
    "gen_image": ("images",),
    "gen_video": ("first", "last", "refs", "ref_video", "edit_video"),
}
_VIDEO_ROLES = _ROLES["gen_video"]
_ROLE_MEDIA = {
    "images": "image",
    "first": "image",
    "last": "image",
    "refs": "image",
    "ref_video": "video",
    "edit_video": "video",
}
_TEXT_SOURCES = frozenset({"text", "dropdown", "gen_text", "library"})
_NO_MODEL = ResolvedModel(None, None, None, None, "model_missing")
ATTACHMENT_UNAVAILABLE = "附件已删除或不可用，请重新选择"
CONNECTION_BROKEN = "连线已断开，请重新连接"
UNBOUND_EDGE = "「{name}」的连线没有接到任何位置，请删掉这条连线后重新连接"
STYLE_UNSUPPORTED = "当前模型不支持这种声音要求，请重新选择"
VOICE_TEXT_TOO_LONG = "朗读文本超过 {limit} 字（当前 {count} 字）"


def placeholder_video_url(asset_id: str) -> str:
    """运行前检查组装请求用的占位地址：只用于校验，不会被提交。"""
    return f"https://canvas.invalid/assets/{asset_id}"


def _params(data: Mapping[str, Any]) -> Mapping[str, Any]:
    params = data.get("params")
    return params if isinstance(params, Mapping) else {}


def _node_data(node: Mapping[str, Any]) -> Mapping[str, Any]:
    data = node.get("data")
    return data if isinstance(data, Mapping) else {}


def _name(node: Mapping[str, Any]) -> str:
    return str(node.get("name") or "")


@dataclass
class NodeEvaluation:
    node_id: str
    node_type: str
    model: ResolvedModel
    problems: list[Problem] = field(default_factory=list)
    texts: list[UpstreamText] = field(default_factory=list)
    media: dict[str, list[str]] = field(default_factory=dict)
    upstream: list[str] = field(default_factory=list)
    # 本批会重新生成、还没有产出的上游：不当缺产出报，只是「等它」
    pending_upstream: list[str] = field(default_factory=list)
    text_assets: list[str] = field(default_factory=list)
    fingerprint: str | None = None
    request: CanvasRequest | None = None
    _payload: dict[str, Any] | None = None  # 算指纹的输入，只供测试与排查，不进任何接口


class Evaluator:
    def __init__(
        self,
        ctx: EvalContext,
        *,
        video_urls: Mapping[str, str] | None = None,
        planned: Iterable[str] = (),
        fresh: Iterable[str] = (),
    ) -> None:
        """planned：本批会重新生成、还没有产出的上游（运行前检查用，也可逐个 mark_planned）；
        fresh：本批已经 succeeded / reused 的上游，不做过期判断（执行器用）。两者不应相交，
        相交时按计划内处理（取上游产出时先看 planned）。"""
        self._ctx = ctx
        nodes = ctx.snapshot.get("nodes") if isinstance(ctx.snapshot, Mapping) else None
        edges = ctx.snapshot.get("edges") if isinstance(ctx.snapshot, Mapping) else None
        self._nodes: Mapping[str, Any] = nodes if isinstance(nodes, Mapping) else {}
        self._edges: Mapping[str, Any] = edges if isinstance(edges, Mapping) else {}
        self._video_urls = video_urls or {}
        self._planned: set[str] = set(planned)
        self._fresh: frozenset[str] = frozenset(fresh)
        self._cache: dict[str, NodeEvaluation] = {}
        self._stale: dict[str, bool] = {}
        self._readers: dict[str, set[str]] = {}  # 上游 → 缓存评估里读过它的节点

    def mark_planned(self, node_id: str) -> None:
        """把一个节点标为「本批会重新生成」：之后评估它的下游时，它的旧结果不当输入，下游只记
        pending_upstream。按计划顺序调用时它的下游还没评估；计划卡在环上时下游可能已被评估并缓存，
        这里把（递归）读过它的已缓存评估连同过期判断一起逐出，下次按新口径重算。"""
        self._planned.add(node_id)
        pending = list(self._readers.get(node_id, ()))
        while pending:
            reader = pending.pop()
            if self._cache.pop(reader, None) is None:
                continue
            self._stale.pop(reader, None)
            pending.extend(self._readers.get(reader, ()))

    # ---- 过期（spec §7.9 stale，向下游传递）----
    def is_stale(self, node_id: str) -> bool:
        if node_id in self._fresh:
            # 本批已完成的上游就是它最新的结果，执行器传进来；不递归（C15 / 审查 S-1）
            return False
        if node_id in self._stale:
            return self._stale[node_id]
        self._stale[node_id] = False  # 文档是无环的；先占位防御脏数据
        result = self._ctx.results.get(node_id)
        if result is None or not result.usable:
            return False
        ev = self.evaluate(node_id)
        stale = (
            ev.fingerprint is None
            or ev.fingerprint != result.fingerprint
            or any(self.is_stale(u) for u in ev.upstream)
        )
        self._stale[node_id] = stale
        return stale

    # ---- 评估 ----
    def evaluate(self, node_id: str, *, with_request: bool = False) -> NodeEvaluation:
        if not with_request and node_id in self._cache:
            return self._cache[node_id]
        ev = self._evaluate(node_id, with_request=with_request)
        if not with_request:
            self._cache[node_id] = ev
            for upstream_id in ev.upstream:
                self._readers.setdefault(upstream_id, set()).add(node_id)
        return ev

    def _evaluate(self, node_id: str, *, with_request: bool) -> NodeEvaluation:
        node = self._nodes.get(node_id)
        data = node.get("data") if isinstance(node, Mapping) else None
        if not isinstance(node, Mapping) or not isinstance(data, Mapping):
            ev = NodeEvaluation(node_id, "", _NO_MODEL)
            ev.problems.append(problem(node_id, "node", "node_missing"))
            return ev
        node_type = str(node.get("type"))
        model = resolve_node_model(node, self._ctx.enabled, self._ctx.visible_ids)
        ev = NodeEvaluation(node_id, node_type, model)
        if model.code is not None:
            field_name = "mode" if model.code == "mode_unsupported" else "model"
            mode = str(data.get("mode"))
            ev.problems.append(
                problem(node_id, field_name, model.code, mode=MODE_LABEL.get(mode, mode))
            )
        hashes, texts_ok = self._texts(ev, data, with_request=with_request)
        media_ok = self._media(ev, data)
        unbound = self._unbound_edges(ev, data)
        # 「无权」有两种形状：整组无权时 model_id 与 info 都是 None，落到具体模型但无权时
        # 两者都有值；这里只按 info 在不在决定查不查参数，不假定无权时一定有具体模型
        info = model.info
        image_form: ImageFormValues | None = None
        video_form: VideoFormValues | None = None
        if node_type == "gen_image" and info is not None:
            image_form = image_form_values(info, _params(data))
            self._param_checks(ev, info, image_form.params, image_form.seed)
            self._image_count(ev, data, image_capacity(info))
        elif node_type == "gen_text" and info is not None:
            if model.code != "model_no_images":  # 不看图的模型已报「不接收图片」，不再报张数
                self._image_count(ev, data, image_capacity(info))
            if model.code != "model_no_video":  # 不能看视频的模型已报过，不再报时长
                text_video_check(ev, self._ctx)
        elif node_type == "gen_video":
            if info is not None:
                video_form = video_form_values(info, _params(data))
                self._param_checks(ev, info, video_form.params, video_form.seed)
            self._video_checks(ev, data, unbound_images=unbound.count("image"))
        elif node_type == "gen_voice" and info is not None:
            self._voice_checks(ev, data, info)
        self._text_presence(ev, data, video_form)
        self._references(ev, data)
        if model.model_id is not None and texts_ok and media_ok:
            ev._payload = self._payload(ev, data, hashes, image_form, video_form)
            ev.fingerprint = make_fingerprint(ev._payload)
        if with_request and not ev.problems and not ev.pending_upstream and info is not None:
            self._build_request(ev, data, info, image_form, video_form)
        return ev

    # ---- 连线 ----
    def _edge_source(self, node_id: str, edge_id: str) -> tuple[str, Mapping[str, Any]] | None:
        """连到本节点的连线的来源（id, 节点）；连线不在、终点不是本节点、来源不在都算断开。"""
        edge = self._edges.get(edge_id)
        if not isinstance(edge, Mapping) or edge.get("target") != node_id:
            return None
        source_id = edge.get("source")
        source = self._nodes.get(source_id) if isinstance(source_id, str) else None
        if not isinstance(source_id, str) or not isinstance(source, Mapping):
            return None
        return source_id, source

    def _text_edges(
        self, node_id: str, data: Mapping[str, Any]
    ) -> list[tuple[str, str, Mapping[str, Any]]]:
        """本节点的上游文本：text_order 里、确实连到本节点的文本来源（连线 id, 来源 id, 来源节点）。
        已连上但不在 text_order 里的文本连线不算（C1 / C6：上游文本只按 text_order 拼接与引用）。"""
        out: list[tuple[str, str, Mapping[str, Any]]] = []
        order = data.get("text_order")
        for edge_id in order if isinstance(order, list) else []:
            found = self._edge_source(node_id, edge_id) if isinstance(edge_id, str) else None
            if found is not None and found[1].get("type") in _TEXT_SOURCES:
                out.append((edge_id, found[0], found[1]))
        return out

    # ---- 上游文本 ----
    def _texts(
        self, ev: NodeEvaluation, data: Mapping[str, Any], *, with_request: bool
    ) -> tuple[list[str], bool]:
        """按 text_order 解析上游文本；返回（按顺序的正文哈希, 是否全部解析到）。"""
        hashes: list[str] = []
        ok = True
        for edge_id, source_id, source in self._text_edges(ev.node_id, data):
            name = _name(source)
            sdata = _node_data(source)
            stype = source.get("type")
            content: str | None
            sha: str | None
            if stype == "text":
                content = str(sdata.get("text") or "")
                if not content.strip():
                    ev.problems.append(problem(source_id, "upstream", "input_empty", name=name))
                sha = text_sha256(content)
            elif stype == "dropdown":
                selected = sdata.get("selected")
                content = selected if isinstance(selected, str) and selected else ""
                if not content:
                    ev.problems.append(problem(source_id, "upstream", "input_empty", name=name))
                sha = text_sha256(content)
            elif stype == "gen_text":
                asset_id = self._upstream_output(ev, source_id, name)
                if asset_id is None:
                    ok = False
                    continue
                result = self._ctx.results[source_id]  # 能取到产出说明结果可用，哈希才能进指纹
                content = self._ctx.texts.get(asset_id)
                ev.text_assets.append(asset_id)
                sha = result.text_sha256 or (text_sha256(content) if content is not None else None)
            else:
                asset_id = sdata.get("asset_id")
                if asset_id is None:
                    # 套用模版后的空输入：说「还没有内容」，不说「素材已删除」（第 4 批 D31）
                    ev.problems.append(problem(source_id, "upstream", "input_empty", name=name))
                    ok = False
                    continue
                info = self._ctx.assets.get(asset_id) if isinstance(asset_id, str) else None
                if info is None or not info.usable or info.kind != "text":
                    ev.problems.append(
                        problem(source_id, "upstream", "input_unavailable", name=name)
                    )
                    ok = False
                    continue
                content = self._ctx.texts.get(info.id)
                ev.text_assets.append(info.id)
                sha = info.text_sha256 or (text_sha256(content) if content is not None else None)
            if content is None:
                if with_request:
                    ev.problems.append(
                        problem(source_id, "upstream", "input_unavailable", name=name)
                    )
                content = ""
            if sha is None:
                ok = False
            else:
                hashes.append(sha)
            ev.texts.append(UpstreamText(edge_id, source_id, name, content))
        return hashes, ok

    def _upstream_output(self, ev: NodeEvaluation, source_id: str, name: str) -> str | None:
        ev.upstream.append(source_id)
        if source_id in self._planned:
            if source_id not in ev.pending_upstream:
                ev.pending_upstream.append(source_id)
            return None
        result = self._ctx.results.get(source_id)
        if result is None or not result.usable or not result.outputs:
            ev.problems.append(problem(source_id, "upstream", "upstream_not_ready", name=name))
            return None
        if self.is_stale(source_id):
            ev.problems.append(problem(source_id, "upstream", "upstream_stale", name=name))
        return result.outputs[0]

    # ---- 素材槽位 ----
    def _media(self, ev: NodeEvaluation, data: Mapping[str, Any]) -> bool:
        ok = True
        for role in _ROLES.get(ev.node_type, ()):
            want = _ROLE_MEDIA[role]
            ev.media[role] = []
            for kind, ref_id in _slot_refs(data, role):
                if kind == "asset":
                    info = self._ctx.assets.get(ref_id)
                    if info is None or not info.usable or info.kind != want:
                        ev.problems.append(
                            problem(
                                ev.node_id,
                                role,
                                "input_unavailable",
                                message=ATTACHMENT_UNAVAILABLE,
                            )
                        )
                        ok = False
                        continue
                    ev.media[role].append(info.id)
                    continue
                found = self._edge_source(ev.node_id, ref_id)
                if found is None:
                    ev.problems.append(
                        problem(ev.node_id, role, "input_unavailable", message=CONNECTION_BROKEN)
                    )
                    ok = False
                    continue
                source_id, source = found
                name = _name(source)
                if source.get("type") in ("gen_image", "gen_video"):
                    output = self._upstream_output(ev, source_id, name)
                    if output is None:
                        ok = False
                        continue
                    ev.media[role].append(output)
                    continue
                asset_id = _node_data(source).get("asset_id")
                info = None
                if source.get("type") in ASSET_SOURCE_TYPES:
                    if asset_id is None:
                        # 套用模版后的空输入：说「还没有内容」，不说「素材已删除」（第 4 批 D31）
                        ev.problems.append(problem(source_id, "upstream", "input_empty", name=name))
                        ok = False
                        continue
                    info = self._ctx.assets.get(asset_id) if isinstance(asset_id, str) else None
                if info is None or not info.usable or info.kind != want:
                    ev.problems.append(
                        problem(source_id, "upstream", "input_unavailable", name=name)
                    )
                    ok = False
                    continue
                ev.media[role].append(info.id)
        return ok

    def _unbound_edges(self, ev: NodeEvaluation, data: Mapping[str, Any]) -> list[str]:
        """连进本节点、却没放进任何位置的连线：图片 / 视频不在任何槽位也不在 overflow 里，文本
        不在 text_order 里。都不当输入，逐条报出；返回它们的媒体类型（首帧 / 首尾帧模式按实际
        占用算张数时要用）。"""
        accepted = ACCEPTS.get(ev.node_type, frozenset())
        bound = edge_refs({"data": data})
        media: list[str] = []
        for edge_id in self._edges:
            found = None if edge_id in bound else self._edge_source(ev.node_id, edge_id)
            kind = output_media(found[1]) if found is not None else None
            if found is None or kind is None or kind not in accepted:
                continue
            source_id, source = found
            ev.problems.append(
                problem(
                    source_id,
                    "upstream",
                    "overflow_pending",
                    message=UNBOUND_EDGE.format(name=_name(source)),
                )
            )
            media.append(kind)
        return media

    def _image_count(self, ev: NodeEvaluation, data: Mapping[str, Any], capacity: int) -> None:
        count = len(_slot_refs(data, "images"))
        if count > capacity:
            ev.problems.append(
                problem(ev.node_id, "images", "images_too_many", limit=capacity, count=count)
            )

    # ---- 参数 ----
    def _param_checks(
        self, ev: NodeEvaluation, info: Mapping[str, Any], params: Mapping[str, Any], seed: str
    ) -> None:
        if info.get("model_id") in QWEN_IMAGE_3_IDS:
            message = image_request_guard(str(info["model_id"]), dict(params))
            if message:
                ev.problems.append(builder_problem(ev.node_id, message))
        for key in invalid_param_keys(info, params):
            ev.problems.append(problem(ev.node_id, f"params.{key}", "param_invalid"))
        seed_message = seed_problem(info, seed)
        if seed_message:
            ev.problems.append(problem(ev.node_id, "seed", "seed_invalid", message=seed_message))

    # ---- 视频模式与槽位（检查本体在 evaluate_video）----
    def _video_checks(
        self, ev: NodeEvaluation, data: Mapping[str, Any], *, unbound_images: int
    ) -> None:
        video_checks(ev, data, self._ctx, unbound_images=unbound_images)

    def _duration_check(self, ev: NodeEvaluation, mode: str) -> None:
        duration_check(ev, mode, self._ctx)

    # ---- 语音 ----
    def _voice_checks(
        self, ev: NodeEvaluation, data: Mapping[str, Any], info: Mapping[str, Any]
    ) -> None:
        tts = info.get("tts") or {}
        voices = {v.get("voice_id") for v in tts.get("voices") or [] if isinstance(v, Mapping)}
        voice = data.get("voice_id")
        if not isinstance(voice, str) or voice not in voices:
            ev.problems.append(problem(ev.node_id, "voice", "voice_missing"))
        # 有情绪选项的模型把「声音要求」原样当情绪值提交；换模型留下的文字描述不在选项里时
        # 上游会悄悄丢掉，这里按不合法的参数值报出（C1「值不在当前模型选项里：保留并标红」）
        emotions = tts.get("emotions") or []
        style = data.get("style")
        if emotions and isinstance(style, str) and style and style not in emotions:
            ev.problems.append(
                problem(ev.node_id, "style", "param_invalid", message=STYLE_UNSUPPORTED)
            )

    # ---- 文字是否足够 ----
    def _text_presence(
        self, ev: NodeEvaluation, data: Mapping[str, Any], video_form: VideoFormValues | None
    ) -> None:
        has_upstream = bool(self._text_edges(ev.node_id, data))
        if ev.node_type == "gen_voice":
            if not str(data.get("text") or "").strip() and not has_upstream:
                ev.problems.append(problem(ev.node_id, "text", "text_missing"))
            return
        multi = video_form is not None and video_form.shots_enabled
        image_only = (
            ev.node_type == "gen_image"
            and ev.model.info is not None
            and ev.model.info.get("allows_image_only") is True
            and bool(_slot_refs(data, "images"))
        )
        if (
            not multi
            and not image_only
            and not str(data.get("prompt") or "").strip()
            and not has_upstream
        ):
            ev.problems.append(problem(ev.node_id, "prompt", "prompt_missing"))

    # ---- @ 引用 ----
    def _references(self, ev: NodeEvaluation, data: Mapping[str, Any]) -> None:
        """候选 = text_order 里全部上游文本节点（不管内容是否可用）+ 本节点图片槽位。"""
        if ev.node_type == "gen_voice":
            return
        candidates = [
            UpstreamText(edge_id, source_id, "", "")
            for edge_id, source_id, _ in self._text_edges(ev.node_id, data)
        ]
        labels = image_ref_labels(ev.node_type, data)
        invalid = resolve_markers(
            str(data.get("prompt") or ""), texts=candidates, labels=labels
        ).invalid
        if invalid:
            ev.problems.append(problem(ev.node_id, "ref", "ref_invalid"))

    # ---- 指纹输入（C8）----
    def _payload(
        self,
        ev: NodeEvaluation,
        data: Mapping[str, Any],
        hashes: list[str],
        image_form: ImageFormValues | None,
        video_form: VideoFormValues | None,
    ) -> dict[str, Any]:
        """只放 JSON 标量 / 列表 / 字典；节点名、位置、画布 id 都不参与。"""
        spec = ev.model.mode
        payload: dict[str, Any] = {
            "type": ev.node_type,
            "model_id": ev.model.model_id,
            "mode": spec.mode if spec is not None else None,
            "texts": hashes,
        }
        if ev.node_type == "gen_voice":
            voice, style = data.get("voice_id"), data.get("style")
            payload["voice"] = {
                "text": str(data.get("text") or ""),
                "voice_id": voice,
                "style": style,
            }
            if ev.model.info is not None:
                payload["params"] = voice_request_params(
                    ev.model.info, voice=voice, style=style, node_params=_params(data)
                )
            return payload
        payload["prompt"] = str(data.get("prompt") or "")
        if ev.node_type in ("gen_text", "gen_image"):
            payload["images"] = ev.media.get("images", [])
        if ev.node_type == "gen_text" and ev.media.get("ref_video"):
            # 只在接了视频时才进指纹：没接视频的文本节点指纹与加这个位置之前逐字节相同
            payload["ref_video"] = ev.media["ref_video"][0]
        if image_form is not None:
            payload.update(params=image_form.params, seed=image_form.seed)
        if ev.node_type == "gen_video":
            for role in _VIDEO_ROLES:
                values = ev.media.get(role, [])
                payload[role] = values if role == "refs" else (values[0] if values else None)
            if video_form is not None:
                payload.update(
                    params=video_form.params,
                    seed=video_form.seed,
                    negative_prompt=video_form.negative_prompt.strip(),
                    shots_enabled=video_form.shots_enabled,
                    shots=video_form.shots if video_form.shots_enabled else [],
                )
        return payload

    # ---- 组装请求 ----
    def _build_request(
        self,
        ev: NodeEvaluation,
        data: Mapping[str, Any],
        info: Mapping[str, Any],
        image_form: ImageFormValues | None,
        video_form: VideoFormValues | None,
    ) -> None:
        node_id, node_type = ev.node_id, ev.node_type
        result: CanvasRequest | str
        if node_type == "gen_voice":
            result = build_voice_request(
                info,
                text=voice_text(str(data.get("text") or ""), ev.texts),
                voice=data.get("voice_id"),
                style=data.get("style"),
                node_params=_params(data),
            )
        else:
            labels = image_ref_labels(node_type, data)
            prompt = assemble_prompt(
                node_type, str(data.get("prompt") or ""), texts=ev.texts, labels=labels
            ).text
            images = ev.media.get("images", [])
            if node_type == "gen_text":
                videos = ev.media.get("ref_video") or []
                result = build_text_request(
                    info,
                    prompt=prompt,
                    images=images,
                    video=self._video_media(videos[0]) if videos else None,
                )
            elif image_form is not None:
                result = build_image_request(
                    info,
                    ImageRequestInput(
                        prompt=prompt,
                        params=image_form.params,
                        seed=image_form.seed,
                        input_asset_ids=slot_ordered_inputs(info, images=images),
                    ),
                )
            elif video_form is not None:
                result = build_video_request(info, self._video_input(ev, info, prompt, video_form))
            else:
                return
        if isinstance(result, str):
            ev.problems.append(builder_problem(node_id, result))
            return
        if result.prompt != MULTI_SHOT_PLACEHOLDER:  # 多镜头的占位不算用户写的字
            field_name = "text" if node_type == "gen_voice" else "prompt"
            if not result.prompt and not (
                node_type == "gen_image"
                and info.get("allows_image_only") is True
                and result.input_asset_ids
            ):
                # 拼好之后才发现是空的（如上游文本只有空白）：与生成页「提示词为空」同一道检查
                code = "text_missing" if node_type == "gen_voice" else "prompt_missing"
                ev.problems.append(problem(node_id, field_name, code))
                return
            limit = info.get("prompt_max_length")
            if isinstance(limit, int) and len(result.prompt) > limit:
                count = len(result.prompt)
                message = (
                    VOICE_TEXT_TOO_LONG.format(limit=limit, count=count)
                    if node_type == "gen_voice"
                    else None
                )
                ev.problems.append(
                    problem(
                        node_id,
                        field_name,
                        "prompt_too_long",
                        message=message,
                        limit=limit,
                        count=count,
                    )
                )
                return
        ev.request = result

    def _video_media(self, asset_id: str) -> VideoMedia:
        """一段视频素材 + 给上游用的地址
        （执行器签好的；运行前检查没有签，用占位地址只校验不提交）。"""
        asset = self._ctx.assets.get(asset_id)
        return VideoMedia(
            asset_id=asset_id,
            url=self._video_urls.get(asset_id) or placeholder_video_url(asset_id),
            duration=asset.duration if asset is not None else None,
            width=asset.width if asset is not None else None,
            height=asset.height if asset is not None else None,
        )

    def _video_input(
        self, ev: NodeEvaluation, info: Mapping[str, Any], prompt: str, form: VideoFormValues
    ) -> VideoRequestInput:
        spec = ev.model.mode
        role = "edit_video" if spec is not None and spec.mode == "edit" else "ref_video"
        videos = ev.media.get(role) or []
        video = self._video_media(videos[0]) if videos else None
        firsts, lasts = ev.media.get("first") or [], ev.media.get("last") or []
        first = firsts[0] if firsts else None
        last = lasts[0] if lasts else None
        return VideoRequestInput(
            prompt=prompt,
            params=form.params,
            seed=form.seed,
            negative_prompt=form.negative_prompt,
            shots_enabled=form.shots_enabled,
            shots=form.shots,
            input_asset_ids=slot_ordered_inputs(
                info, first=first, last=last, refs=ev.media.get("refs", [])
            ),
            video=video,
        )
