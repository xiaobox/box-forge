"""运行前检查的问题（计划 C4）：码 + 给用户看的中文说明。前端 lib/problemCopy.ts 对拍码的全集。"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from app.canvas.prompting import has_cjk


@dataclass(frozen=True)
class Problem:
    node_id: str
    field: str
    code: str
    message: str
    detail: str | None = None
    # 这条问题是在检查哪个生成节点时报出来的（node_id 是问题挂在哪个节点上，上游问题挂在上游）
    subject: str | None = None


PROBLEM_TEMPLATES: dict[str, str] = {
    "node_missing": "这个节点已经不在了",
    "model_missing": "请先选择模型",
    "model_offline": "这个模型已下线，请换一个模型",
    "model_no_permission": "你当前无权使用这个模型，请换一个模型",
    "model_needs_images": "这个模型需要参考图，请接入图片或换一个模型",
    "model_no_images": "这个模型不接收图片，请移除图片或换一个支持看图 / 参考图的模型",
    "model_no_video": "这个模型不能看视频，请移除视频或换一个能看视频的模型",
    "mode_unsupported": "当前模型不支持「{mode}」，请切换输入模式",
    "prompt_missing": "请填写提示词，或连入文字",
    "prompt_too_long": "提示词超过 {limit} 字（当前 {count} 字）",
    "text_missing": "朗读文本不能为空",
    "voice_missing": "请选择音色",
    "param_invalid": "有一项参数当前模型不支持，请重新选择",
    "seed_invalid": "随机种子不符合要求",
    "negative_prompt_too_long": "反向提示词超过上限",
    "shots_invalid": "分镜设置不完整",
    "first_missing": "请放入首帧",
    "last_missing": "这个模型要求尾帧，请放入尾帧",
    "images_too_many": "最多 {limit} 张图片，当前 {count} 张，请移除多余的",
    "images_too_few": "至少需要 {limit} 张参考图",
    "ref_media_missing": "请至少放入 1 张参考图或 1 段参考视频",
    "ref_video_unsupported": "这个模型不接收参考视频，请移除视频或换一个模型",
    "edit_video_missing": "请放入要编辑的视频",
    "video_duration": "这段视频的时长不符合要求",
    "overflow_pending": "有放不下的素材，请移除或切换输入模式",
    "ref_invalid": "提示词里有失效的引用，请删除或重新选择",
    "input_empty": "「{name}」还没有内容",
    "input_unavailable": "「{name}」的素材已删除或不可用，请重新选择",
    "upstream_not_ready": "先生成上游「{name}」",
    "upstream_stale": "上游「{name}」的输入已变化，先重新生成它",
    "request_invalid": "这组设置当前模型不接受，请调整后再试",
    "nothing_to_run": "画布上还没有生成节点",
    "upstream_failed": "上游「{name}」没有生成成功，这次没有执行",
}
PROBLEM_CODES: frozenset[str] = frozenset(PROBLEM_TEMPLATES)
GENERIC_REQUEST = PROBLEM_TEMPLATES["request_invalid"]


def problem(
    node_id: str,
    field: str,
    code: str,
    *,
    message: str | None = None,
    detail: str | None = None,
    **values: Any,
) -> Problem:
    return Problem(
        node_id, field, code, message or PROBLEM_TEMPLATES[code].format(**values), detail
    )


# 中文说明 → 字段与码，按开头判断。组装器（与生成页一字不差）与生成服务抛出的中文原文共用这一张表：
# 同一句话不论由哪一层抛出，都落到同一个码和字段
_MESSAGE_RULES: tuple[tuple[str, str, str], ...] = (
    ("请输入提示词", "prompt", "prompt_missing"),
    ("请输入要合成的文字", "text", "text_missing"),
    ("反向提示词", "negative_prompt", "negative_prompt_too_long"),
    ("分镜", "shots", "shots_invalid"),
    ("第 ", "shots", "shots_invalid"),
    ("各镜头", "shots", "shots_invalid"),
    ("多镜头", "shots", "shots_invalid"),
    ("请至少提供", "refs", "ref_media_missing"),
    ("参考视频", "ref_video", "request_invalid"),
    ("这段视频", "edit_video", "video_duration"),
    ("请选择一段要修改的视频", "edit_video", "edit_video_missing"),
    ("提示词里的", "prompt", "request_invalid"),
    ("请选择音色", "voice", "voice_missing"),
    ("Seedance 2.0 参考视频", "ref_video", "request_invalid"),
)


def builder_problem(node_id: str, message: str) -> Problem:
    """组装器或生成服务的中文说明 → 问题：按开头归到字段与码，认不出的落 request。"""
    for prefix, field, code in _MESSAGE_RULES:
        if message.startswith(prefix):
            return Problem(node_id, field, code, message)
    return Problem(node_id, "request", "request_invalid", message)


_PROMPT_LIMIT = re.compile(r"^prompt must be <= (\d+) chars$")
_NEGATIVE_LIMIT = re.compile(r"^negative_prompt must be <= (\d+) chars$")
_KLING_FPS = re.compile(r"^Kling-O3 reference video must be (\d+)-(\d+) fps; current=[\d.]+fps$")
_KLING_SIZE = re.compile(
    r"^Kling-O3 reference video dimensions must be (\d+)-(\d+)px per side; "
    r"current=(\d+)x(\d+)px$"
)
_SEED_KEY = re.compile(r"随机种子 seed ?")
_KLING_O3_NAME = "可灵 v3 Omni"


def service_problem(node_id: str, exc: Exception) -> Problem:
    """生成服务 prepare_generation 抛出的业务异常 → 问题。

    英文说明映射成中文，不让工程说法漏给用户；映射不了的给通用中文，原文放 detail。"""
    if isinstance(exc, KeyError):
        return problem(node_id, "model", "model_offline")
    if isinstance(exc, PermissionError):
        return problem(node_id, "model", "model_no_permission")
    text = str(exc)
    if match := _PROMPT_LIMIT.match(text):
        return problem(
            node_id, "prompt", "prompt_too_long", message=f"提示词超过 {match.group(1)} 字"
        )
    if match := _NEGATIVE_LIMIT.match(text):
        return problem(
            node_id,
            "negative_prompt",
            "negative_prompt_too_long",
            message=f"反向提示词超过 {match.group(1)} 字",
        )
    if text.startswith("Kling-O3 reference video must be 3-10 seconds"):
        return problem(
            node_id,
            "ref_video",
            "video_duration",
            message=f"{_KLING_O3_NAME} 的参考视频需要 3–10 秒",
        )
    if match := _KLING_FPS.match(text):
        # 不带「当前 X 帧/秒」：服务端只保留一位小数，23.976 被拒时写成 24.0，说出来自相矛盾
        low, high = match.groups()
        message = f"{_KLING_O3_NAME} 的参考视频需要 {low}–{high} 帧/秒，请换一段视频"
        return problem(node_id, "ref_video", "request_invalid", message=message)
    if match := _KLING_SIZE.match(text):
        low, high, width, height = match.groups()
        message = (
            f"{_KLING_O3_NAME} 的参考视频每边需要 {low}–{high} 像素（当前 {width}×{height}），"
            "请换一段视频"
        )
        return problem(node_id, "ref_video", "request_invalid", message=message)
    if text.endswith("requires prompt"):
        return problem(node_id, "prompt", "prompt_missing")
    if _SEED_KEY.search(text):
        # 服务端中文原文里夹着参数键名「seed」，给用户看的说明去掉它
        return problem(node_id, "seed", "seed_invalid", message=_SEED_KEY.sub("随机种子", text))
    if has_cjk(text):
        return builder_problem(node_id, text)
    return problem(node_id, "request", "request_invalid", detail=text)
