"""视频节点的模式、槽位与参考 / 编辑视频时长检查（节点评估的一部分，由 evaluate.Evaluator 委托）。

只从 slot_refs、rules、model_catalog、problems、context 取东西；NodeEvaluation 只在类型检查时导入，
不在运行时导入 evaluate（evaluate 导入本模块，反过来会在加载时报「partially initialized module」）。
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any

from app.canvas.context import EvalContext
from app.canvas.model_catalog import video_input_seconds
from app.canvas.problems import problem
from app.canvas.rules import MODE_IMAGE_CAP
from app.canvas.slot_refs import DURATION_UNKNOWN, seconds_text, slot_refs
from app.providers.ucloud.text_models import TEXT_VIDEO_SECONDS

if TYPE_CHECKING:
    from app.canvas.evaluate import NodeEvaluation


def video_checks(
    ev: NodeEvaluation, data: Mapping[str, Any], ctx: EvalContext, *, unbound_images: int
) -> None:
    node_id = ev.node_id
    spec = ev.model.mode
    mode = str(data.get("mode"))
    overflow = data.get("overflow")
    if isinstance(overflow, list) and overflow:
        ev.problems.append(problem(node_id, "overflow", "overflow_pending"))
    if mode in MODE_IMAGE_CAP:
        first = slot_refs(data, "first")
        last = slot_refs(data, "last")
        if not first:
            ev.problems.append(problem(node_id, "first", "first_missing"))
        if spec is not None and spec.mode == "first_last" and spec.tail_required and not last:
            ev.problems.append(problem(node_id, "last", "last_missing"))
        # 实际占用 = 首尾帧位 + 没放进任何位置的图片连线（写入规则只在连线、改模式时拦容量）
        cap = MODE_IMAGE_CAP[mode]
        count = len(first) + len(last) + unbound_images
        if count > cap:
            ev.problems.append(problem(node_id, "first", "images_too_many", limit=cap, count=count))
    elif mode == "reference" and spec is not None:
        count = len(slot_refs(data, "refs"))
        has_video = bool(slot_refs(data, "ref_video"))
        if count > spec.max_images:
            ev.problems.append(
                problem(node_id, "refs", "images_too_many", limit=spec.max_images, count=count)
            )
        elif count < spec.min_images:
            ev.problems.append(problem(node_id, "refs", "images_too_few", limit=spec.min_images))
        if has_video and not spec.ref_video:
            ev.problems.append(problem(node_id, "ref_video", "ref_video_unsupported"))
        requires_media = (ev.model.info or {}).get("requires_reference_media")
        if requires_media and count == 0 and not has_video:
            ev.problems.append(problem(node_id, "refs", "ref_media_missing"))
    elif mode == "edit" and not slot_refs(data, "edit_video"):
        ev.problems.append(problem(node_id, "edit_video", "edit_video_missing"))
    duration_check(ev, mode, ctx)


def duration_check(ev: NodeEvaluation, mode: str, ctx: EvalContext) -> None:
    """参考 / 编辑视频的时长：有单独依据的按模型登记值，
    其余按生成页参考视频上传的 3–10 秒（D11）。"""
    role = "edit_video" if mode == "edit" else "ref_video"
    spec = ev.model.mode
    videos = ev.media.get(role) or []
    if not videos or ev.model.model_id is None or spec is None:
        return
    if role == "ref_video" and not spec.ref_video:
        return  # 已报「不接收参考视频」
    low, high = video_input_seconds(ev.model.model_id)
    asset = ctx.assets.get(videos[0])
    duration = asset.duration if asset is not None else None
    if duration is None:
        ev.problems.append(problem(ev.node_id, role, "video_duration", message=DURATION_UNKNOWN))
    elif not low <= duration <= high:
        model_name = str((ev.model.info or {}).get("display_name") or "")
        message = (
            f"这段视频 {seconds_text(duration)} 秒，{model_name}需要 "
            f"{seconds_text(low)}–{seconds_text(high)} 秒的视频"
        )
        ev.problems.append(problem(ev.node_id, role, "video_duration", message=message))


def text_video_check(ev: NodeEvaluation, ctx: EvalContext) -> None:
    """文本生成节点接的视频：时长要在 TEXT_VIDEO_SECONDS 内
    （接口约定 §4.3）。"""
    videos = ev.media.get("ref_video") or []
    if not videos:
        return
    low, high = TEXT_VIDEO_SECONDS
    asset = ctx.assets.get(videos[0])
    duration = asset.duration if asset is not None else None
    if duration is None:
        message = DURATION_UNKNOWN
    elif duration > high:
        message = (
            f"这段视频 {seconds_text(duration)} 秒，"
            f"文本模型一次最多看 {seconds_text(high)} 秒，请裁剪后再试"
        )
    elif duration < low:
        message = f"这段视频不到 {seconds_text(low)} 秒，请换一段长一点的视频"
    else:
        return
    ev.problems.append(problem(ev.node_id, "ref_video", "video_duration", message=message))
