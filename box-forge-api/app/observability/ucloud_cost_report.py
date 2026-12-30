"""UCloud AstraFlow daily cost report."""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any
from zoneinfo import ZoneInfo

import httpx

from app.observability.feishu_alerter import send_feishu_interactive_card
from app.observability.logging import get_logger
from app.observability.ucloud_cloudmonitor import sign_ucloud_request
from app.settings import Settings, get_settings

logger = get_logger(__name__)


@dataclass(frozen=True)
class UCloudCostReport:
    day_label: str
    recent_label: str
    day_total: str
    recent_total: str
    recent_avg_daily: str
    recent_max_daily: str
    sandbox_total: str
    day_model_top: list[tuple[str, str]] = field(default_factory=list)
    recent_model_top: list[tuple[str, str]] = field(default_factory=list)
    project_distribution: list[tuple[str, str, str]] = field(default_factory=list)
    recent_days: int = 7


def _secret_value(value: Any) -> str:
    if hasattr(value, "get_secret_value"):
        return str(value.get_secret_value())
    return str(value or "")


def _cost_public_key(settings: Settings) -> str:
    return _secret_value(settings.ucloud_cost_report_public_key) or _secret_value(
        settings.ucloud_cloudmonitor_public_key
    )


def _cost_private_key(settings: Settings) -> str:
    return _secret_value(settings.ucloud_cost_report_private_key) or _secret_value(
        settings.ucloud_cloudmonitor_private_key
    )


def _cost_project_id(settings: Settings) -> str:
    return settings.ucloud_cost_report_project_id or settings.ucloud_cloudmonitor_project_id


def cost_report_is_configured(settings: Settings) -> bool:
    return bool(
        settings.ucloud_cost_report_enabled
        and _cost_public_key(settings)
        and _cost_private_key(settings)
        and _cost_project_id(settings)
    )


def build_ucloud_cost_query_params(
    *,
    settings: Settings,
    action: str,
    start_time: int,
    end_time: int,
    extra: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    params: dict[str, Any] = {
        "Action": action,
        "PublicKey": _cost_public_key(settings),
        "ProjectId": _cost_project_id(settings),
        "StartTime": start_time,
        "EndTime": end_time,
    }
    if extra:
        params.update(dict(extra))
    params["Signature"] = sign_ucloud_request(params, private_key=_cost_private_key(settings))
    return params


def _format_amount(value: Any) -> str:
    raw = str(value if value is not None else "0").strip() or "0"
    try:
        amount = Decimal(raw)
    except InvalidOperation:
        return raw
    return format(amount.normalize(), "f")


def _summary(payload: Mapping[str, Any]) -> Mapping[str, Any]:
    summary = payload.get("Summary")
    if isinstance(summary, Mapping):
        return summary
    data = payload.get("Data")
    nested_summary = data.get("Summary") if isinstance(data, Mapping) else None
    if isinstance(nested_summary, Mapping):
        return nested_summary
    return {}


def _list_from_payload(payload: Mapping[str, Any], keys: tuple[str, ...]) -> list[Any]:
    data = payload.get("Data") if isinstance(payload.get("Data"), Mapping) else {}
    for container in (payload, data):
        if not isinstance(container, Mapping):
            continue
        for key in keys:
            value = container.get(key)
            if isinstance(value, list):
                return value
    return []


def _parse_model_top(payload: Mapping[str, Any]) -> list[tuple[str, str]]:
    rows = _list_from_payload(
        payload,
        (
            "KeyDistribution",
            "ModelDistribution",
            "ServiceDistribution",
            "TopItems",
            "Items",
        ),
    )
    parsed: list[tuple[str, str]] = []
    for row in rows:
        if not isinstance(row, Mapping):
            continue
        name = (
            row.get("Key")
            or row.get("Model")
            or row.get("ModelName")
            or row.get("ServiceName")
            or row.get("Name")
        )
        amount = row.get("Amount") or row.get("Cost") or row.get("TotalAmount")
        if name is None or amount is None:
            continue
        parsed.append((str(name), _format_amount(amount)))
    return parsed


def _parse_project_distribution(payload: Mapping[str, Any]) -> list[tuple[str, str, str]]:
    rows = _list_from_payload(payload, ("ProjectDistribution", "OrganizationDistribution"))
    parsed: list[tuple[str, str, str]] = []
    for row in rows:
        if not isinstance(row, Mapping):
            continue
        name = row.get("ProjectName") or row.get("OrganizationName") or row.get("Name")
        amount = row.get("Amount") or row.get("Cost") or row.get("TotalAmount")
        percent = row.get("Percent") or row.get("Ratio") or ""
        if name is None or amount is None:
            continue
        parsed.append((str(name), _format_amount(amount), str(percent)))
    return parsed


def _day_window(day: datetime) -> tuple[datetime, datetime]:
    start = datetime.combine(day.date(), time.min, tzinfo=day.tzinfo)
    end = datetime.combine(day.date(), time(23, 59, 59), tzinfo=day.tzinfo)
    return start, end


def _timestamp(dt: datetime) -> int:
    return int(dt.timestamp())


async def _post_ucloud_cost_request(
    *,
    settings: Settings,
    params: Mapping[str, Any],
    client: httpx.AsyncClient,
) -> dict[str, Any]:
    response = await client.post(settings.ucloud_cost_report_endpoint_url, json=dict(params))
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise ValueError("UCloud cost API returned a non-object JSON response.")
    ret_code = int(payload.get("RetCode") or 0)
    if ret_code != 0:
        action = params.get("Action", "unknown")
        message = payload.get("Message") or "UCloud cost API failed"
        raise ValueError(f"{action}: {ret_code}: {message}")
    return payload


async def fetch_ucloud_cost_report(
    *,
    settings: Settings,
    client: httpx.AsyncClient,
    now: datetime | None = None,
) -> UCloudCostReport:
    tz = ZoneInfo(settings.ucloud_cost_report_timezone)
    current = (now or datetime.now(tz)).astimezone(tz)
    report_day_start, report_day_end = _day_window(current)

    recent_days = max(1, settings.ucloud_cost_report_recent_days)
    recent_start_day = current - timedelta(days=recent_days - 1)
    recent_start, _ = _day_window(recent_start_day)

    day_overview = await _post_ucloud_cost_request(
        settings=settings,
        client=client,
        params=build_ucloud_cost_query_params(
            settings=settings,
            action="GetCostOverview",
            start_time=_timestamp(report_day_start),
            end_time=_timestamp(report_day_end),
        ),
    )
    recent_overview = await _post_ucloud_cost_request(
        settings=settings,
        client=client,
        params=build_ucloud_cost_query_params(
            settings=settings,
            action="GetCostOverview",
            start_time=_timestamp(recent_start),
            end_time=_timestamp(report_day_end),
        ),
    )
    day_model_analysis = await _post_ucloud_cost_request(
        settings=settings,
        client=client,
        params=build_ucloud_cost_query_params(
            settings=settings,
            action="GetModelVerseCostAnalysis",
            start_time=_timestamp(report_day_start),
            end_time=_timestamp(report_day_end),
            extra={"TopN": settings.ucloud_cost_report_top_n},
        ),
    )
    recent_model_analysis = await _post_ucloud_cost_request(
        settings=settings,
        client=client,
        params=build_ucloud_cost_query_params(
            settings=settings,
            action="GetModelVerseCostAnalysis",
            start_time=_timestamp(recent_start),
            end_time=_timestamp(report_day_end),
            extra={"TopN": settings.ucloud_cost_report_top_n},
        ),
    )
    sandbox_analysis = await _post_ucloud_cost_request(
        settings=settings,
        client=client,
        params=build_ucloud_cost_query_params(
            settings=settings,
            action="GetSandboxCostAnalysis",
            start_time=_timestamp(recent_start),
            end_time=_timestamp(report_day_end),
        ),
    )

    day_summary = _summary(day_overview)
    recent_summary = _summary(recent_overview)
    sandbox_summary = _summary(sandbox_analysis)

    recent_label = f"{recent_start:%Y-%m-%d} ~ {report_day_start:%Y-%m-%d}"
    return UCloudCostReport(
        day_label=report_day_start.strftime("%Y-%m-%d"),
        recent_label=recent_label,
        day_total=_format_amount(day_summary.get("TotalAmount")),
        recent_total=_format_amount(recent_summary.get("TotalAmount")),
        recent_avg_daily=_format_amount(recent_summary.get("AvgDailyAmount")),
        recent_max_daily=_format_amount(recent_summary.get("MaxDailyAmount")),
        sandbox_total=_format_amount(sandbox_summary.get("TotalAmount")),
        day_model_top=_parse_model_top(day_model_analysis),
        recent_model_top=_parse_model_top(recent_model_analysis),
        project_distribution=_parse_project_distribution(recent_overview),
        recent_days=recent_days,
    )


def _lark_md(content: str) -> dict[str, str]:
    return {"tag": "lark_md", "content": content}


def _card_div(content: str) -> dict[str, Any]:
    return {"tag": "div", "text": _lark_md(content)}


def _format_model_top_md(items: list[tuple[str, str]]) -> str:
    if not items:
        return "_暂无模型明细_"
    return "\n".join(
        f"{index}. **{name}** - ${amount}" for index, (name, amount) in enumerate(items, start=1)
    )


def _format_project_distribution_md(items: list[tuple[str, str, str]]) -> str:
    if not items:
        return "_暂无项目分布明细_"
    lines: list[str] = []
    for name, amount, percent in items:
        suffix = f" ({percent}%)" if percent else ""
        lines.append(f"- **{name}** - ${amount}{suffix}")
    return "\n".join(lines)


def build_cost_report_card(report: UCloudCostReport) -> dict[str, Any]:
    """Build a Feishu interactive card for the daily AstraFlow cost report."""
    return {
        "config": {"wide_screen_mode": True},
        "header": {
            "template": "turquoise",
            "title": {
                "tag": "plain_text",
                "content": f"💸 box-forge 成本日报 · {report.day_label}",
            },
        },
        "elements": [
            _card_div(
                "\n".join(
                    [
                        f"📅 **今日成本**: ${report.day_total}",
                        f"📊 **近 {report.recent_days} 天成本** "
                        f"({report.recent_label}): ${report.recent_total}",
                        f"📈 **近 {report.recent_days} 天日均**: ${report.recent_avg_daily}",
                        f"🔺 **最高单日**: ${report.recent_max_daily}",
                        f"🧪 **沙箱服务**: ${report.sandbox_total}",
                    ]
                )
            ),
            {"tag": "hr"},
            _card_div(f"🎯 **今日模型服务 Top**\n{_format_model_top_md(report.day_model_top)}"),
            {"tag": "hr"},
            _card_div(
                f"🧭 **近 {report.recent_days} 天模型服务 Top**\n"
                f"{_format_model_top_md(report.recent_model_top)}"
            ),
            {"tag": "hr"},
            _card_div(
                f"🏗️ **项目分布**\n{_format_project_distribution_md(report.project_distribution)}"
            ),
            {
                "tag": "note",
                "elements": [
                    _lark_md("统计口径: UCloud AstraFlow 账单 API。定时发送: 每天 19:00。")
                ],
            },
        ],
    }


FetchReport = Callable[..., Awaitable[UCloudCostReport]]
SendCard = Callable[..., Awaitable[None]]


async def report_ucloud_daily_cost(
    ctx: dict[str, Any],
    *,
    settings: Settings | None = None,
    fetch_report: FetchReport | None = None,
    send_card: SendCard | None = None,
) -> dict[str, Any]:
    del ctx
    settings = settings or get_settings()
    if not settings.ucloud_cost_report_enabled:
        return {"sent": False, "reason": "disabled"}

    webhook_url = settings.ucloud_cost_report_feishu_webhook_url
    if not _secret_value(webhook_url):
        return {"sent": False, "reason": "missing_webhook"}

    if fetch_report is None and not cost_report_is_configured(settings):
        return {"sent": False, "reason": "missing_ucloud_config"}

    fetch = fetch_report or fetch_ucloud_cost_report
    send = send_card or send_feishu_interactive_card

    async with httpx.AsyncClient(timeout=settings.ucloud_cost_report_timeout_seconds) as client:
        report = await fetch(settings=settings, client=client)

    card = build_cost_report_card(report)
    await send(
        card=card,
        webhook_url=webhook_url,
        webhook_secret=settings.ucloud_cost_report_feishu_webhook_secret,
    )
    logger.info(
        "ucloud_cost_report_sent",
        day=report.day_label,
        day_total=report.day_total,
        recent_total=report.recent_total,
    )
    return {
        "sent": True,
        "day_total": report.day_total,
        "recent_total": report.recent_total,
    }
