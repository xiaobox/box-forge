"""内置示例清单的读取与校验（spec 2026-10-07 §5，计划 C57 / 任务 2a）。

读文件与算校验值都是同步 IO，异步调用方用 asyncio.to_thread 调 load_manifest。
"""

from __future__ import annotations

import hashlib
import json
import re
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any, TypeGuard

from app.canvas.builtin_examples.ids import asset_id_for, template_id_for
from app.canvas.template_publish import referenced_template_asset_ids

DATA_DIR = Path(__file__).resolve().parent / "data"
MAX_TOTAL_BYTES = 8 * 1024 * 1024
MAX_FILE_BYTES = 2_621_440
KEY_PATTERN = r"[a-z0-9][a-z0-9-]{0,63}"
TITLE_MAX = 60
NAME_MAX = 64
MEDIA = {"image", "video", "audio", "text"}

_KEY_RE = re.compile(KEY_PATTERN)
_SHA256_RE = re.compile(r"[0-9a-f]{64}")
_FILE_PARTS = ("original", "thumb", "card")
_MOCK_PREFIX = "mock/"
# 开发机 Finder 会生成；git 与部署环境里没有。只按文件名精确放过，其他隐藏文件照样报错
_IGNORED_FILE_NAMES = {".DS_Store"}


class ManifestInvalid(ValueError):  # noqa: N818
    pass


@dataclass(frozen=True)
class FileRef:
    path: str
    sha256: str
    size: int


@dataclass(frozen=True)
class BuiltinAsset:
    id: uuid.UUID
    media: str
    mime_type: str
    width: int | None
    height: int | None
    duration_seconds: float | None
    name: str
    text_excerpt: str | None
    original: FileRef
    thumb: FileRef | None
    card: FileRef | None


@dataclass(frozen=True)
class BuiltinExample:
    key: str
    order: int
    title: str
    snapshot: dict[str, Any]
    examples: dict[str, Any]
    assets: tuple[BuiltinAsset, ...]

    @property
    def template_id(self) -> uuid.UUID:
        return template_id_for(self.key)


@dataclass(frozen=True)
class Manifest:
    root: Path
    examples: tuple[BuiltinExample, ...]


def _is_int(value: Any) -> TypeGuard[int]:
    return isinstance(value, int) and not isinstance(value, bool)


def _optional_int(value: Any, where: str, field: str) -> int | None:
    if value is None:
        return None
    if not _is_int(value):
        raise ManifestInvalid(f"{where} 的 {field} 不是整数")
    return value


def _optional_float(value: Any, where: str, field: str) -> float | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise ManifestInvalid(f"{where} 的 {field} 不是数字")
    return float(value)


def _check_path(key: str, where: str, path: Any) -> str:
    """相对路径、以 key/ 开头、不含 ..（读文件之前查，防止逃出 files/）。"""
    if not isinstance(path, str) or not path:
        raise ManifestInvalid(f"{where} 的文件路径缺失")
    pure = PurePosixPath(path)
    if (
        "\\" in path
        or pure.is_absolute()
        or pure.as_posix() != path
        or ".." in pure.parts
        or len(pure.parts) < 2
        or pure.parts[0] != key
    ):
        raise ManifestInvalid(f"{where} 的文件路径不合规（须是 {key}/ 下的相对路径）：{path}")
    return path


def _file_ref_fields(where: str, raw: Any) -> tuple[str, int]:
    if not isinstance(raw, Mapping):
        raise ManifestInvalid(f"{where} 不是对象")
    sha = raw.get("sha256")
    size = raw.get("size")
    if not isinstance(sha, str) or not _SHA256_RE.fullmatch(sha):
        raise ManifestInvalid(f"{where} 的校验值格式不对")
    if not _is_int(size) or size < 0:
        raise ManifestInvalid(f"{where} 的 size 不是非负整数")
    return sha, size


def _verify_file(root: Path, where: str, ref: FileRef) -> None:
    target = root / "files" / ref.path
    if not target.is_file():
        raise ManifestInvalid(f"{where} 的文件不存在：{ref.path}")
    actual = target.stat().st_size
    if actual != ref.size:
        raise ManifestInvalid(f"{where} 的文件大小 {actual} 与清单记录 {ref.size} 不符：{ref.path}")
    if ref.size > MAX_FILE_BYTES:
        raise ManifestInvalid(
            f"{where} 有 {ref.size} 字节，超过单个文件上限 {MAX_FILE_BYTES}：{ref.path}"
        )
    if hashlib.sha256(target.read_bytes()).hexdigest() != ref.sha256:
        raise ManifestInvalid(f"{where} 的文件校验值不一致：{ref.path}")


def _parse_asset(root: Path, key: str, index: int, raw: Any) -> BuiltinAsset:
    where = f"示例 {key} 的第 {index + 1} 个文件"
    if not isinstance(raw, Mapping):
        raise ManifestInvalid(f"{where} 不是对象")
    media = raw.get("media")
    name = raw.get("name")
    mime_type = raw.get("mime_type")
    if not isinstance(media, str) or media not in MEDIA:
        raise ManifestInvalid(f"{where} 的媒体类型不认识：{media}")
    if not isinstance(name, str) or not 1 <= len(name) <= NAME_MAX:
        raise ManifestInvalid(f"{where} 的名字须是 1–{NAME_MAX} 字")
    where = f"示例 {key} 的文件「{name}」"
    if not isinstance(mime_type, str) or not mime_type:
        raise ManifestInvalid(f"{where} 的 mime_type 缺失")
    text_excerpt = raw.get("text_excerpt")
    if text_excerpt is not None and not isinstance(text_excerpt, str):
        raise ManifestInvalid(f"{where} 的 text_excerpt 不是字符串")
    width = _optional_int(raw.get("width"), where, "width")
    height = _optional_int(raw.get("height"), where, "height")
    duration = _optional_float(raw.get("duration_seconds"), where, "duration_seconds")

    # 先查三个文件引用的路径，再核对 id，再碰磁盘
    raw_refs: dict[str, Mapping[str, Any] | None] = {}
    paths: dict[str, str] = {}
    for part in _FILE_PARTS:
        ref_raw = raw.get(part)
        if ref_raw is None and part != "original":
            raw_refs[part] = None
            continue
        if not isinstance(ref_raw, Mapping):
            raise ManifestInvalid(f"{where} 的 {part} 不是对象")
        raw_refs[part] = ref_raw
        paths[part] = _check_path(key, f"{where} 的 {part}", ref_raw.get("file"))

    if raw.get("id") != str(asset_id_for(key, raw)):
        raise ManifestInvalid(f"{where} 的文件 id 与内容推导出的不一致：{raw.get('id')}")

    refs: dict[str, FileRef | None] = {}
    for part in _FILE_PARTS:
        ref_raw = raw_refs[part]
        if ref_raw is None:
            refs[part] = None
            continue
        sha, size = _file_ref_fields(f"{where} 的 {part}", ref_raw)
        ref = FileRef(path=paths[part], sha256=sha, size=size)
        _verify_file(root, f"{where} 的 {part}", ref)
        refs[part] = ref

    original = refs["original"]
    if original is None:  # 上面已拦下 original 缺失，这里只为收窄类型
        raise ManifestInvalid(f"{where} 缺 original")
    return BuiltinAsset(
        id=uuid.UUID(str(raw["id"])),
        media=media,
        mime_type=mime_type,
        width=width,
        height=height,
        duration_seconds=duration,
        name=name,
        text_excerpt=text_excerpt,
        original=original,
        thumb=refs["thumb"],
        card=refs["card"],
    )


def _mock_nodes(snapshot: Mapping[str, Any]) -> list[str]:
    found: list[str] = []
    nodes = snapshot.get("nodes")
    for node_id, node in nodes.items() if isinstance(nodes, Mapping) else []:
        data = node.get("data") if isinstance(node, Mapping) else None
        if not isinstance(data, Mapping):
            continue
        for field in ("model_id", "family_id"):
            value = data.get(field)
            if isinstance(value, str) and value.startswith(_MOCK_PREFIX):
                found.append(f"{node_id}（{value}）")
    return found


def _parse_example(root: Path, index: int, raw: Any) -> BuiltinExample:
    if not isinstance(raw, Mapping):
        raise ManifestInvalid(f"第 {index + 1} 个示例不是对象")
    key = raw.get("key")
    if not isinstance(key, str) or not _KEY_RE.fullmatch(key):
        raise ManifestInvalid(f"第 {index + 1} 个示例的 key 不合规：{key}")
    order = raw.get("order")
    if not _is_int(order) or order < 1:
        raise ManifestInvalid(f"示例 {key} 的 order 不是正整数：{order}")
    title = raw.get("title")
    if not isinstance(title, str) or title.strip() != title or not 1 <= len(title) <= TITLE_MAX:
        raise ManifestInvalid(f"示例 {key} 的名称须是 1–{TITLE_MAX} 字、前后不带空白：{title!r}")
    snapshot = raw.get("snapshot")
    if (
        not isinstance(snapshot, dict)
        or not isinstance(snapshot.get("nodes"), dict)
        or not isinstance(snapshot.get("edges"), dict)
    ):
        raise ManifestInvalid(f"示例 {key} 的画布内容缺 nodes / edges")
    examples = raw.get("examples")
    if not isinstance(examples, dict):
        raise ManifestInvalid(f"示例 {key} 的示例结果不是对象")
    raw_assets = raw.get("assets")
    if not isinstance(raw_assets, list):
        raise ManifestInvalid(f"示例 {key} 的文件列表不是列表")

    assets = tuple(_parse_asset(root, key, i, item) for i, item in enumerate(raw_assets))

    owned = {str(asset.id) for asset in assets}
    referenced = referenced_template_asset_ids(snapshot, examples)
    if referenced != owned:
        unused = ", ".join(sorted(owned - referenced)) or "无"
        dangling = ", ".join(sorted(referenced - owned)) or "无"
        raise ManifestInvalid(
            f"示例 {key} 的文件与引用对不上：没被引用的 {unused}；引用了却没有文件的 {dangling}"
        )
    mocks = _mock_nodes(snapshot)
    if mocks:
        raise ManifestInvalid(f"示例 {key} 用了模拟模型：{', '.join(mocks)}")

    return BuiltinExample(
        key=key,
        order=order,
        title=title,
        snapshot=snapshot,
        examples=examples,
        assets=assets,
    )


def _file_refs(example: BuiltinExample) -> list[FileRef]:
    return [
        ref for asset in example.assets for ref in (asset.original, asset.thumb, asset.card) if ref
    ]


def load_manifest(root: Path = DATA_DIR) -> Manifest:
    try:
        raw = json.loads((root / "manifest.json").read_text("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ManifestInvalid(f"内置示例清单读不出来：{exc}") from exc
    if not isinstance(raw, Mapping):
        raise ManifestInvalid("内置示例清单格式不对：顶层不是对象")
    fmt = raw.get("format")
    if not _is_int(fmt) or fmt != 1:
        raise ManifestInvalid(f"内置示例清单格式版本不认识：{fmt}")
    raw_examples = raw.get("examples")
    if not isinstance(raw_examples, list):
        raise ManifestInvalid("内置示例清单格式不对：examples 不是列表")

    examples = tuple(_parse_example(root, i, item) for i, item in enumerate(raw_examples))

    seen_keys: set[str] = set()
    for example in examples:
        if example.key in seen_keys:
            raise ManifestInvalid(f"示例 key 重复：{example.key}")
        seen_keys.add(example.key)
    seen_orders: dict[int, str] = {}
    for example in examples:
        if example.order in seen_orders:
            raise ManifestInvalid(
                f"示例 order 重复：{example.order}（{seen_orders[example.order]} 与 {example.key}）"
            )
        seen_orders[example.order] = example.key
    seen_paths: set[str] = set()
    total = 0
    for example in examples:
        for ref in _file_refs(example):
            if ref.path in seen_paths:
                raise ManifestInvalid(f"示例 {example.key} 的文件路径重复：{ref.path}")
            seen_paths.add(ref.path)
            total += ref.size
    if total > MAX_TOTAL_BYTES:
        raise ManifestInvalid(f"全部文件合计 {total} 字节，超过上限 {MAX_TOTAL_BYTES}")

    files_dir = root / "files"
    if files_dir.is_dir():
        stray = sorted(
            rel
            for rel in (p.relative_to(files_dir).as_posix() for p in files_dir.rglob("*"))
            if rel not in seen_paths
            and (files_dir / rel).is_file()
            and PurePosixPath(rel).name not in _IGNORED_FILE_NAMES
        )
        if stray:
            raise ManifestInvalid(f"files/ 下有清单之外的文件：{', '.join(stray)}")

    return Manifest(root=root, examples=examples)


def read_file(manifest: Manifest, path: str) -> bytes:
    return (manifest.root / "files" / path).read_bytes()
