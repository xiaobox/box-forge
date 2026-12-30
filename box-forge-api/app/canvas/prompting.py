"""提示词拼接与 @ 引用（spec §6.5、计划 C6）。纯函数；标记只由界面插入。

本节点提示词是独立的指令段；没被引用的上游文本按 text_order 附在后面，每段「节点名：内容」、
段间空一行。文本节点的上游段前加「上游内容：」（与文本生成平台系统提示的称呼一致）。
"""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

MARKER_RE = re.compile(r"@\[\[(node|ref:edge|ref:asset):([A-Za-z0-9_-]{1,64})\]\]")
UPSTREAM_HEADER = "上游内容："
_CJK_RE = re.compile(r"[㐀-䶿一-鿿豈-﫿]")


def rewrite_markers(value: Any, replace: Callable[[re.Match[str]], str]) -> Any:
    """整份值（字典 / 列表 / 字符串任意嵌套）里每个字符串的 @ 标记交给 replace 改写，返回新值。
    模版发布与套用都用它：标记可能出现在任何文本字段（提示词、便签正文、节点名、Dropdown 选项）。"""
    if isinstance(value, str):
        return MARKER_RE.sub(replace, value)
    if isinstance(value, list):
        return [rewrite_markers(item, replace) for item in value]
    if isinstance(value, dict):
        return {key: rewrite_markers(item, replace) for key, item in value.items()}
    return value


@dataclass(frozen=True)
class UpstreamText:
    edge_id: str
    node_id: str
    name: str
    content: str


@dataclass(frozen=True)
class ImageRefLabels:
    numbered: Mapping[tuple[str, str], int] = field(default_factory=dict)
    first: tuple[str, str] | None = None
    last: tuple[str, str] | None = None


@dataclass(frozen=True)
class ResolvedPrompt:
    text: str
    used_edges: frozenset[str]
    invalid: tuple[str, ...]


def ref_key(ref: Any) -> tuple[str, str] | None:
    if not isinstance(ref, Mapping) or len(ref) != 1:
        return None
    if isinstance(ref.get("edge"), str):
        return ("edge", ref["edge"])
    if isinstance(ref.get("asset"), str):
        return ("asset", ref["asset"])
    return None


def _numbered(refs: Any) -> dict[tuple[str, str], int]:
    out: dict[tuple[str, str], int] = {}
    for index, ref in enumerate(refs if isinstance(refs, list) else []):
        key = ref_key(ref)
        if key is not None and key not in out:
            out[key] = index + 1
    return out


def image_ref_labels(node_type: str, data: Mapping[str, Any]) -> ImageRefLabels:
    if node_type == "gen_video":
        return ImageRefLabels(
            numbered=_numbered(data.get("refs")),
            first=ref_key(data.get("first")),
            last=ref_key(data.get("last")),
        )
    return ImageRefLabels(numbered=_numbered(data.get("images")))


def has_cjk(text: str) -> bool:
    return _CJK_RE.search(text) is not None


def _has_letters(text: str) -> bool:
    return any(ch.isalpha() for ch in text)


def language_basis(prompt: str, texts: Sequence[UpstreamText]) -> str:
    """判断图片称呼用中文还是英文的依据（D24 / 第 2 批终审分诊 #6）。依次取第一个有文字的来源：
    ① 去掉全部标记后的本节点提示词；② 被 @ 引用的上游正文；③ 没被引用、按规则附在后面的上游正文。
    「有文字」= 含字母或汉字；只剩空白、标点或数字都不算（「@人设 3 @参考图」也改按上游判断）。
    都没有文字时返回最后一个来源（判成英文）。不再把「@人设 @参考图」或「只有 @参考图、中文人设
    附在后面」判成英文而中英混排；本节点写了字的照旧按本节点判断。"""
    bare = MARKER_RE.sub("", prompt)
    if _has_letters(bare):
        return bare
    referenced = [m.group(2) for m in MARKER_RE.finditer(prompt) if m.group(1) == "node"]
    by_node = {t.node_id: t.content for t in texts}
    quoted = " ".join(by_node.get(node_id, "") for node_id in referenced)
    if _has_letters(quoted):
        return quoted
    return " ".join(t.content for t in texts if t.node_id not in referenced)


def resolve_markers(
    prompt: str, *, texts: Sequence[UpstreamText], labels: ImageRefLabels
) -> ResolvedPrompt:
    chinese = has_cjk(language_basis(prompt, texts))
    by_node = {t.node_id: t for t in texts}
    used: set[str] = set()
    invalid: list[str] = []

    def replace(match: re.Match[str]) -> str:
        kind, target = match.group(1), match.group(2)
        if kind == "node":
            source = by_node.get(target)
            if source is None:
                invalid.append(match.group(0))
                return ""
            used.add(source.edge_id)
            return source.content.strip()
        key = ("edge", target) if kind == "ref:edge" else ("asset", target)
        if labels.first == key:
            return "首帧" if chinese else "first frame"
        if labels.last == key:
            return "尾帧" if chinese else "last frame"
        number = labels.numbered.get(key)
        if number is None:
            invalid.append(match.group(0))
            return ""
        return f"图{number}" if chinese else f"image {number}"

    text = MARKER_RE.sub(replace, prompt)
    return ResolvedPrompt(text=text, used_edges=frozenset(used), invalid=tuple(invalid))


def assemble_prompt(
    node_type: str, prompt: str, *, texts: Sequence[UpstreamText], labels: ImageRefLabels
) -> ResolvedPrompt:
    resolved = resolve_markers(prompt, texts=texts, labels=labels)
    head = resolved.text.strip()
    rest = [t for t in texts if t.edge_id not in resolved.used_edges and t.content.strip()]
    parts = [head] if head else []
    if rest:
        section = "\n\n".join(f"{t.name}：{t.content.strip()}" for t in rest)
        if node_type == "gen_text":
            section = f"{UPSTREAM_HEADER}\n{section}"
        parts.append(section)
    return ResolvedPrompt(
        text="\n\n".join(parts), used_edges=resolved.used_edges, invalid=resolved.invalid
    )


def voice_text(node_text: str, texts: Sequence[UpstreamText]) -> str:
    """语音朗读正文：本节点正文 + 上游文本按顺序合并（换行分隔），不加节点名（避免被念出来）。"""
    parts = [node_text.strip(), *(t.content.strip() for t in texts)]
    return "\n".join(p for p in parts if p)
