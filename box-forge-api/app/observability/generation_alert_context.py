"""Best-effort request/result context for terminal generation alerts."""

from __future__ import annotations

import copy
import json
import re
import uuid
from typing import Any
from urllib.parse import urlsplit, urlunsplit

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.infra.object_storage import ObjectStorage
from app.models import Asset, Generation, User
from app.observability.logging import get_logger
from app.settings import Settings

logger = get_logger(__name__)
_PRIVATE_KEY = re.compile(
    r"authorization|cookie|password|secret|token|api[_-]?key|credential|signature|b64_json|base64",
    re.IGNORECASE,
)
_URL_IN_TEXT = re.compile(r"https?://[^\s\"'<>\)]+")


def alert_text_bytes(value: str) -> int:
    # httpx 的 JSON 编码还会转义引号、换行和反斜杠，预算必须计入这些字节。
    return len(json.dumps(value, ensure_ascii=False).encode("utf-8")) - 2


def truncate_alert_text(value: str, byte_limit: int) -> str:
    if alert_text_bytes(value) <= byte_limit:
        return value
    suffix = f"…[截断，原文 {len(value)} 字符]"
    budget = byte_limit - alert_text_bytes(suffix)
    lo, hi = 0, len(value)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if alert_text_bytes(value[:mid]) <= budget:
            lo = mid
        else:
            hi = mid - 1
    return value[:lo] + suffix


def _safe_value(value: Any, *, depth: int = 0) -> Any:
    if depth > 8:
        return "[嵌套内容已省略]"
    if isinstance(value, dict):
        return {
            str(key): (
                "[已隐藏]" if _PRIVATE_KEY.search(str(key)) else _safe_value(v, depth=depth + 1)
            )
            for key, v in value.items()
        }
    if isinstance(value, list):
        items = [_safe_value(v, depth=depth + 1) for v in value[:30]]
        if len(value) > 30:
            items.append(f"[另有 {len(value) - 30} 项]")
        return items
    if isinstance(value, str):
        if value.startswith("data:"):
            return "[内联媒体已省略]"

        def clean_url(match: re.Match[str]) -> str:
            try:
                url = urlsplit(match.group())
                # URL 的路径可定位素材；查询串/用户凭证不进入群消息。
                return urlunsplit((url.scheme, url.netloc.rsplit("@", 1)[-1], url.path, "", ""))
            except ValueError:
                return "[无效 URL]"

        return truncate_alert_text(_URL_IN_TEXT.sub(clean_url, value), 6000)
    return value


def _json_summary(value: Any, byte_limit: int) -> str:
    return truncate_alert_text(
        json.dumps(_safe_value(value), ensure_ascii=False, separators=(",", ":"), default=str),
        byte_limit,
    )


def format_generation_alert_context(context: dict[str, Any]) -> list[str]:
    inputs = context.get("input_assets") or context.get("input_asset_ids") or []
    outputs = context.get("output_assets") or context.get("output_asset_ids") or []
    lines = [
        "",
        "【操作用户】",
        f"用户={truncate_alert_text(str(context.get('user_name') or '姓名未能读取'), 400)}",
        f"user_id={context.get('user_id') or '-'}",
        "【用户输入】",
        f"提示词={truncate_alert_text(str(context.get('prompt') or '（空）'), 3000)}",
        f"提交参数={_json_summary(context.get('params') or {}, 2200)}",
        f"输入素材={_json_summary(inputs, 1800)}",
        "【执行结果】",
        f"状态={context.get('status') or 'failed'}",
        f"external_id={truncate_alert_text(str(context.get('external_id') or '-'), 600)}",
        f"输出素材={_json_summary(outputs, 800) if outputs else '无已保存产物'}",
    ]
    if context.get("failure_stage") == "input_validation":
        lines.append("失败阶段=本地输入检查（尚未提交上游）")
    if context.get("provider_response") is not None:
        raw = context["provider_response"]
        if isinstance(raw, dict):
            priority = ("_persist_errors", "error", "errors", "status", "message")
            raw = {**{k: raw[k] for k in priority if k in raw}, **raw}
        lines.append(f"失败详情摘要={_json_summary(raw, 1600)}")
    if context.get("context_lookup_failed"):
        lines.append("上下文补查失败：已保留用户 ID、原始输入和结果记录。")
    if context.get("media_links_failed"):
        lines.append("素材查看链接生成失败，已保留素材 ID。")
    return lines


def format_generation_asset_links(context: dict[str, Any], *, byte_limit: int) -> str:
    """Only locally minted, scoped URLs retain their signing query parameters."""
    links = context.get("media_links") or []
    if not links:
        return ""
    text = "\n【素材查看链接（约 1 小时有效）】"
    for index, link in enumerate(links):
        line = f"\n{link['label']}: {link['url']}"
        if alert_text_bytes(text + line) + 120 > byte_limit:
            text += f"\n[另有 {len(links) - index} 个链接未展示，可凭素材 ID 查询]"
            break
        text += line
    return text if alert_text_bytes(text) <= byte_limit else ""


async def build_generation_alert_context(
    session: AsyncSession, gen: Generation, *, settings: Settings
) -> dict[str, Any]:
    context: dict[str, Any] = {
        "user_id": str(gen.user_id),
        "user_name": None,
        "prompt": gen.prompt,
        "params": copy.deepcopy(gen.params or {}),
        "status": gen.status,
        "external_id": gen.external_id,
        "input_asset_ids": [str(aid) for aid in gen.input_asset_ids or []],
        "output_asset_ids": [str(aid) for aid in gen.output_asset_ids or []],
        "provider_response": copy.deepcopy(gen.provider_response),
        "context_lookup_failed": False,
    }
    gen_id = str(gen.id)
    user_id = gen.user_id
    inputs = [(f"input_asset_ids[{i}]", aid) for i, aid in enumerate(context["input_asset_ids"])]
    for key in ("video_asset_id", "audio_asset_id"):
        if context["params"].get(key):
            inputs.append((f"params.{key}", str(context["params"][key])))
    outputs = [(f"output_asset_ids[{i}]", aid) for i, aid in enumerate(context["output_asset_ids"])]
    asset_ids: set[uuid.UUID] = set()
    for _, aid in inputs + outputs:
        try:
            parsed = uuid.UUID(aid)
        except ValueError:
            continue
        if parsed.int:
            asset_ids.add(parsed)

    def describe(refs: list[tuple[str, str]], assets: dict[str, Any]) -> list[dict[str, Any]]:
        described = []
        for source, aid in refs:
            item = {"位置": source, "asset_id": aid}
            if aid == str(uuid.UUID(int=0)):
                item["状态"] = "空槽"
            elif aid in assets:
                item.update(assets[aid])
            else:
                item["状态"] = (
                    "元数据未能读取" if context["context_lookup_failed"] else "素材记录不存在"
                )
            described.append(item)
        return described

    assets: dict[str, Any] = {}
    storage_keys: dict[str, str] = {}
    try:
        context["user_name"] = await session.scalar(select(User.name).where(User.id == user_id))
        if asset_ids:
            rows = await session.scalars(select(Asset).where(Asset.id.in_(asset_ids)))
            origin = urlsplit(settings.feishu_redirect_uri)
            base_url = urlunsplit((origin.scheme, origin.netloc, "", "", ""))
            for asset in rows:
                meta: dict[str, Any] = {
                    "kind": asset.kind,
                    "mime_type": asset.mime_type,
                    "size_bytes": asset.size_bytes,
                    "width": asset.width,
                    "height": asset.height,
                    "duration_seconds": (
                        float(asset.duration_seconds)
                        if asset.duration_seconds is not None
                        else None
                    ),
                    "状态": "已删除" if asset.deleted_at else "记录存在",
                }
                if asset.thumbnail_storage_key and not asset.deleted_at:
                    meta["preview_url"] = f"{base_url}/api/v1/assets/{asset.id}/thumb"
                assets[str(asset.id)] = meta
                if not asset.deleted_at:
                    storage_keys[str(asset.id)] = asset.storage_key
    except Exception as exc:
        context["context_lookup_failed"] = True
        logger.warning(
            "generation_alert_context_lookup_failed",
            generation_id=gen_id,
            error_type=type(exc).__name__,
        )
    context["input_assets"] = describe(inputs, assets)
    context["output_assets"] = describe(outputs, assets)
    context["media_links"] = []
    if storage_keys:
        storage: ObjectStorage | None = None
        try:
            # 告警使用短期同源链接，不套用作品流直链的六天缓存窗口。
            storage = ObjectStorage(settings.model_copy(update={"media_direct_urls": False}))
            seen: set[str] = set()
            for source, aid in inputs + outputs:
                if aid in seen or aid not in storage_keys:
                    continue
                seen.add(aid)
                url = await storage.create_presigned_download_url(
                    storage_keys[aid], expires_in=3600
                )
                context["media_links"].append({"label": f"{source} ({aid})", "url": url})
        except Exception as exc:
            context["media_links_failed"] = True
            logger.warning("generation_alert_media_links_failed", error_type=type(exc).__name__)
        finally:
            if storage is not None:
                try:
                    await storage.close()
                except Exception as exc:
                    logger.warning(
                        "generation_alert_media_links_close_failed",
                        error_type=type(exc).__name__,
                    )
    return context
