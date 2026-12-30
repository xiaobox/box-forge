"""UCloud CloudMonitor metrics export + threshold alerts."""

from __future__ import annotations

import asyncio
import hashlib
import time
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

import httpx
from prometheus_client import Gauge

from app.observability.feishu_alerter import send_feishu_alert
from app.observability.health_monitor import (
    _should_send_alert,
    health_check_alert_cooldown,
    reset_recovered_alert_cooldowns,
)
from app.observability.logging import get_logger
from app.settings import Settings, get_settings

logger = get_logger(__name__)

_MAX_METRICS_PER_QUERY = 10
_DEFAULT_LOOKBACK_SECONDS = 15 * 60

UDB_METRICS = (
    "udb_dbspaceusage",
    "udb_db_cpu",
    "udb_db_mem_usage",
    "udb_db_conns",
    "udb_db_qps",
    "udb_db_slowlog_count",
    "udb_db_backup_error_count",
    "udb_db_ping_error_count",
    "udb_db_service_available",
    "udb_disk_io_await",
    "udb_io_utilization_ratio",
    "udb_io_average_queue_size",
    "udb_db_qps_delete",
    "udb_db_qps_insert",
    "udb_db_qps_select",
    "udb_db_qps_update",
    "udb_oom",
)

UHOST_METRICS = (
    "uhost_cpu_used",
    "cloudwatch_memory_usage",
    "cloudwatch_loadavg1m",
    "cloudwatch_loadavg5m",
    "cloudwatch_loadavg15m",
    "cloudwatch_sys_disk_used_per",
    "cloudwatch_data_disk_used_per",
    "cloudwatch_diskpart_inode_usage",
    "cloudwatch_disk_read_only",
    "cloudwatch_cpu_usage_iowait",
    "uhost_disk_read",
    "uhost_disk_write",
    "uhost_disk_read_times",
    "uhost_disk_write_times",
    "uhost_net_in_flow",
    "uhost_net_out_flow",
    "cloudwatch_tcp_establish_count",
    "cloudwatch_tcp_close_wait_count",
    "cloudwatch_process_count",
)

UREDIS_METRICS = (
    "uredis_usage_rate",
    "uredis_used_memory",
    "uredis_connected_clients",
    "uredis_connect_usage_rate",
    "uredis_qps",
    "uredis_total_get_cnt",
    "uredis_total_set_cnt",
    "uredis_keyspace_ratio",
    "uredis_max_rt",
    "uredis_avg_rt",
    "uredis_fragmentation_ratio",
    "uredis_bandwidth_used_ratio",
    "uredis_slave_sync_state",
    "uredis_key_evicted",
    "uredis_input_bytes",
    "uredis_output_bytes",
)

US3_METRICS = (
    "us3_ufile_bucket_total_storage",
    "us3_ufile_ia_storages",
    "us3_ufile_archive_storages",
    "us3_ufile_bucket_download_flow",
    "us3_ufile_bucket_upload_flow",
    "us3_ufile_down_inner_flow",
    "us3_ufile_up_inner_flow",
    "us3_ufile_bucket_total_download",
    "us3_ufile_bucket_total_upload",
    "us3_ufile_bucket_total_delete",
    "us3_ufile_bucket_4xx_status",
    "us3_ufile_bucket_5xx_error",
)

_UCLOUD_CLOUDMONITOR_UP = Gauge(
    "box_forge_ucloud_cloudmonitor_up",
    "UCloud CloudMonitor query success, 1 for up and 0 for down.",
    ["product", "resource_id", "resource_name"],
)
_UCLOUD_CLOUDMONITOR_LAST_SUCCESS = Gauge(
    "box_forge_ucloud_cloudmonitor_last_success_timestamp_seconds",
    "Unix timestamp of the last successful UCloud CloudMonitor query.",
    ["product", "resource_id", "resource_name"],
)
_UCLOUD_METRIC_VALUE = Gauge(
    "box_forge_ucloud_metric_value",
    "Latest value returned by UCloud CloudMonitor.",
    ["product", "resource_id", "resource_name", "metric", "tag"],
)
_UCLOUD_METRIC_TIMESTAMP = Gauge(
    "box_forge_ucloud_metric_timestamp_seconds",
    "Original CloudMonitor sample timestamp for the latest value.",
    ["product", "resource_id", "resource_name", "metric", "tag"],
)


@dataclass(frozen=True)
class UCloudMetricSample:
    timestamp: int
    value: float
    tags: tuple[tuple[str, str], ...] = ()

    @property
    def tag_label(self) -> str:
        if not self.tags:
            return ""
        return ",".join(f"{key}={value}" for key, value in self.tags)


@dataclass(frozen=True)
class UCloudMetricSnapshot:
    up: bool
    resource_id: str
    resource_name: str = ""
    product_key: str = "udb"
    samples: dict[str, list[UCloudMetricSample]] = field(default_factory=dict)
    metric_errors: dict[str, str] = field(default_factory=dict)
    error: str | None = None

    def latest_value(self, metric: str) -> float | None:
        samples = self.samples.get(metric)
        if not samples:
            return None
        return max(samples, key=lambda sample: sample.timestamp).value

    def max_value(self, metric: str) -> float | None:
        samples = self.samples.get(metric)
        if not samples:
            return None
        return max(sample.value for sample in samples)

    def sum_value(self, metric: str) -> float | None:
        samples = self.samples.get(metric)
        if not samples:
            return None
        return sum(sample.value for sample in samples)


UCloudUDBMetricSnapshot = UCloudMetricSnapshot


@dataclass(frozen=True)
class UCloudCloudMonitorResource:
    product_key: str
    resource_id: str
    resource_name: str
    metrics: tuple[str, ...]


@dataclass(frozen=True)
class UCloudCloudMonitorAlert:
    key: str
    level: str
    title: str
    body: str


_last_refresh_monotonic = 0.0
_last_snapshots: list[UCloudMetricSnapshot] = []
_refresh_lock = asyncio.Lock()


def sign_ucloud_request(params: Mapping[str, Any], *, private_key: str) -> str:
    signing_items = ((key, value) for key, value in params.items() if key != "Signature")
    signing_text = "".join(f"{key}{value}" for key, value in sorted(signing_items))
    # UCloud API authentication specifies SHA1 for request signatures.
    return hashlib.sha1(
        (signing_text + private_key).encode("utf-8"),
        usedforsecurity=False,
    ).hexdigest()


def _secret_value(secret: Any) -> str:
    if hasattr(secret, "get_secret_value"):
        return str(secret.get_secret_value())
    return str(secret or "")


def _normalize_tags(raw_tags: Mapping[str, Any] | None) -> tuple[tuple[str, str], ...]:
    if not raw_tags:
        return ()
    return tuple(sorted((str(key), str(value)) for key, value in raw_tags.items()))


def _chunked(values: tuple[str, ...], size: int) -> Iterable[tuple[str, ...]]:
    for start in range(0, len(values), size):
        yield values[start : start + size]


def build_ucloud_metric_query_params(
    *,
    settings: Settings,
    metrics: Iterable[str],
    start_time: int,
    end_time: int,
    product_key: str = "udb",
    resource_id: str | None = None,
) -> dict[str, Any]:
    resource_id = resource_id or settings.ucloud_cloudmonitor_udb_resource_id
    params: dict[str, Any] = {
        "Action": "QueryMetricDataSet",
        "PublicKey": _secret_value(settings.ucloud_cloudmonitor_public_key),
        "Region": settings.ucloud_cloudmonitor_region,
        "ProjectId": settings.ucloud_cloudmonitor_project_id,
        "ProductKey": product_key,
        "StartTime": start_time,
        "EndTime": end_time,
    }
    for index, metric in enumerate(metrics):
        params[f"MetricInfos.{index}.Metric"] = metric
        params[f"MetricInfos.{index}.ResourceId"] = resource_id
    params["Signature"] = sign_ucloud_request(
        params,
        private_key=_secret_value(settings.ucloud_cloudmonitor_private_key),
    )
    return params


def parse_ucloud_metric_response(
    payload: Mapping[str, Any],
    *,
    resource_id: str,
    product_key: str = "udb",
    resource_name: str = "",
) -> UCloudMetricSnapshot:
    ret_code = int(payload.get("RetCode") or 0)
    if ret_code != 0:
        return UCloudMetricSnapshot(
            up=False,
            product_key=product_key,
            resource_id=resource_id,
            resource_name=resource_name,
            error=f"{ret_code}: {payload.get('Message') or 'UCloud CloudMonitor query failed'}",
        )

    data = payload.get("Data") if isinstance(payload.get("Data"), Mapping) else {}
    invalid_resource_ids = data.get("InvalidResourceIds") if isinstance(data, Mapping) else None
    if isinstance(invalid_resource_ids, list) and resource_id in invalid_resource_ids:
        return UCloudMetricSnapshot(
            up=False,
            product_key=product_key,
            resource_id=resource_id,
            resource_name=resource_name,
            error="UCloud CloudMonitor returned the resource id as invalid.",
        )

    samples: dict[str, list[UCloudMetricSample]] = {}
    metric_errors: dict[str, str] = {}
    parsed_resource_name = resource_name
    rows = data.get("List") if isinstance(data, Mapping) else []
    for item in rows if isinstance(rows, list) else []:
        if not isinstance(item, Mapping):
            continue
        metric = str(item.get("Metric") or "")
        if not metric:
            continue
        err_code = int(item.get("ErrCode") or 0)
        if err_code != 0:
            metric_errors[metric] = f"{err_code}: {item.get('ErrMsg') or ''}".strip()
            continue
        results = item.get("Results")
        for result in results if isinstance(results, list) else []:
            if not isinstance(result, Mapping):
                continue
            if result.get("ResourceId") and str(result.get("ResourceId")) != resource_id:
                continue
            if result.get("ResourceName"):
                parsed_resource_name = str(result["ResourceName"])
            values = result.get("Values")
            if not isinstance(values, list) or not values:
                continue
            # 保留窗口全量采样点(此前每个 Result 只留 max(Timestamp) 单点):
            # 事件型计数(OOM / 备份失败 / 5xx)发生在窗口前段、最新采样回落 0
            # 时,压成单点会让告警永远看不到突发。latest_value / max_value /
            # sum_value 访问器按指标语义各取所需。
            tags = _normalize_tags(result.get("TagMap") if isinstance(result, Mapping) else None)
            for value in values:
                if not isinstance(value, Mapping) or "Value" not in value:
                    continue
                samples.setdefault(metric, []).append(
                    UCloudMetricSample(
                        timestamp=int(value.get("Timestamp") or 0),
                        value=float(value["Value"]),
                        tags=tags,
                    )
                )

    return UCloudMetricSnapshot(
        up=True,
        product_key=product_key,
        resource_id=resource_id,
        resource_name=parsed_resource_name,
        samples=samples,
        metric_errors=metric_errors,
    )


def _merge_snapshots(snapshots: list[UCloudMetricSnapshot]) -> UCloudMetricSnapshot:
    if not snapshots:
        return UCloudMetricSnapshot(up=False, resource_id="", error="No CloudMonitor snapshots.")
    base = snapshots[0]
    samples: dict[str, list[UCloudMetricSample]] = {}
    metric_errors: dict[str, str] = {}
    resource_name = base.resource_name
    errors: list[str] = []
    up = True
    for snapshot in snapshots:
        up = up and snapshot.up
        if snapshot.resource_name:
            resource_name = snapshot.resource_name
        if snapshot.error:
            errors.append(snapshot.error)
        for metric, metric_samples in snapshot.samples.items():
            samples.setdefault(metric, []).extend(metric_samples)
        metric_errors.update(snapshot.metric_errors)
    return UCloudMetricSnapshot(
        up=up,
        product_key=base.product_key,
        resource_id=base.resource_id,
        resource_name=resource_name,
        samples=samples,
        metric_errors=metric_errors,
        error="; ".join(errors) or None,
    )


def build_ucloud_cloudmonitor_resources(settings: Settings) -> list[UCloudCloudMonitorResource]:
    resources: list[UCloudCloudMonitorResource] = []
    if settings.ucloud_cloudmonitor_udb_resource_id:
        resources.append(
            UCloudCloudMonitorResource(
                product_key="udb",
                resource_id=settings.ucloud_cloudmonitor_udb_resource_id,
                resource_name=settings.ucloud_cloudmonitor_udb_resource_name,
                metrics=UDB_METRICS,
            )
        )
    if settings.ucloud_cloudmonitor_uhost_resource_id:
        resources.append(
            UCloudCloudMonitorResource(
                product_key="uhost",
                resource_id=settings.ucloud_cloudmonitor_uhost_resource_id,
                resource_name=settings.ucloud_cloudmonitor_uhost_resource_name,
                metrics=UHOST_METRICS,
            )
        )
    if settings.ucloud_cloudmonitor_umem_resource_id:
        resources.append(
            UCloudCloudMonitorResource(
                product_key="uredis",
                resource_id=settings.ucloud_cloudmonitor_umem_resource_id,
                resource_name=settings.ucloud_cloudmonitor_umem_resource_name,
                metrics=UREDIS_METRICS,
            )
        )
    if settings.ucloud_cloudmonitor_us3_resource_id:
        resources.append(
            UCloudCloudMonitorResource(
                product_key="us3",
                resource_id=settings.ucloud_cloudmonitor_us3_resource_id,
                resource_name=settings.ucloud_cloudmonitor_us3_resource_name or settings.s3_bucket,
                metrics=US3_METRICS,
            )
        )
    return resources


def _cloudmonitor_is_configured(settings: Settings) -> bool:
    return bool(
        settings.ucloud_cloudmonitor_enabled
        and _secret_value(settings.ucloud_cloudmonitor_public_key)
        and _secret_value(settings.ucloud_cloudmonitor_private_key)
        and settings.ucloud_cloudmonitor_project_id
        and settings.ucloud_cloudmonitor_region
    )


async def _post_ucloud_request(
    *,
    settings: Settings,
    params: Mapping[str, Any],
    client: httpx.AsyncClient,
) -> dict[str, Any]:
    response = await client.post(
        settings.ucloud_cloudmonitor_endpoint_url,
        json=dict(params),
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise ValueError("UCloud CloudMonitor returned a non-object JSON response.")
    return payload


async def fetch_ucloud_resource_snapshot(
    *,
    settings: Settings,
    resource: UCloudCloudMonitorResource,
    client: httpx.AsyncClient,
    now: int | None = None,
) -> UCloudMetricSnapshot:
    end_time = now or int(time.time())
    start_time = end_time - _DEFAULT_LOOKBACK_SECONDS
    snapshots: list[UCloudMetricSnapshot] = []
    for metrics in _chunked(resource.metrics, _MAX_METRICS_PER_QUERY):
        params = build_ucloud_metric_query_params(
            settings=settings,
            product_key=resource.product_key,
            resource_id=resource.resource_id,
            metrics=metrics,
            start_time=start_time,
            end_time=end_time,
        )
        payload = await _post_ucloud_request(settings=settings, params=params, client=client)
        snapshots.append(
            parse_ucloud_metric_response(
                payload,
                product_key=resource.product_key,
                resource_id=resource.resource_id,
                resource_name=resource.resource_name,
            )
        )
    return _merge_snapshots(snapshots)


def _apply_ucloud_metrics(snapshots: Iterable[UCloudMetricSnapshot]) -> None:
    now = time.time()
    for snapshot in snapshots:
        labels = {
            "product": snapshot.product_key,
            "resource_id": snapshot.resource_id,
            "resource_name": snapshot.resource_name,
        }
        _UCLOUD_CLOUDMONITOR_UP.labels(**labels).set(1 if snapshot.up else 0)
        if snapshot.up:
            _UCLOUD_CLOUDMONITOR_LAST_SUCCESS.labels(**labels).set(now)
        for metric, samples in snapshot.samples.items():
            # samples 是窗口全量序列;Prometheus 导出仍只取 per-(metric, tag)
            # 最新采样,且不依赖列表顺序(上游可能乱序返回)。
            latest_by_tag: dict[str, UCloudMetricSample] = {}
            for sample in samples:
                current = latest_by_tag.get(sample.tag_label)
                if current is None or sample.timestamp >= current.timestamp:
                    latest_by_tag[sample.tag_label] = sample
            for tag_label, sample in latest_by_tag.items():
                metric_labels = {
                    **labels,
                    "metric": metric,
                    "tag": tag_label,
                }
                _UCLOUD_METRIC_VALUE.labels(**metric_labels).set(sample.value)
                _UCLOUD_METRIC_TIMESTAMP.labels(**metric_labels).set(sample.timestamp)


async def collect_ucloud_cloudmonitor_metrics(
    *,
    settings: Settings | None = None,
    force: bool = False,
) -> list[UCloudMetricSnapshot]:
    settings = settings or get_settings()
    if not _cloudmonitor_is_configured(settings):
        return []
    resources = build_ucloud_cloudmonitor_resources(settings)
    if not resources:
        return []

    global _last_refresh_monotonic, _last_snapshots
    ttl = settings.ucloud_cloudmonitor_scrape_ttl_seconds
    if not force and _last_snapshots and time.monotonic() - _last_refresh_monotonic < ttl:
        return _last_snapshots

    async with _refresh_lock:
        if not force and _last_snapshots and time.monotonic() - _last_refresh_monotonic < ttl:
            return _last_snapshots
        snapshots: list[UCloudMetricSnapshot] = []
        timeout = settings.ucloud_cloudmonitor_timeout_seconds
        async with httpx.AsyncClient(timeout=timeout) as client:
            for resource in resources:
                try:
                    snapshots.append(
                        await fetch_ucloud_resource_snapshot(
                            settings=settings,
                            resource=resource,
                            client=client,
                        )
                    )
                except Exception as exc:
                    logger.warning(
                        "ucloud_cloudmonitor_collect_failed",
                        product=resource.product_key,
                        resource_id=resource.resource_id,
                        error_type=type(exc).__name__,
                        error=str(exc),
                    )
                    snapshots.append(
                        UCloudMetricSnapshot(
                            up=False,
                            product_key=resource.product_key,
                            resource_id=resource.resource_id,
                            resource_name=resource.resource_name,
                            error=f"{type(exc).__name__}: {exc}",
                        )
                    )
        _apply_ucloud_metrics(snapshots)
        _last_snapshots = snapshots
        _last_refresh_monotonic = time.monotonic()
        return snapshots


def _fmt_percent(value: float) -> str:
    return f"{value:.1f}%"


def _fmt_bytes(value: float) -> str:
    gib = value / (1024**3)
    if gib >= 1:
        return f"{gib:.1f}GiB"
    mib = value / (1024**2)
    if mib >= 1:
        return f"{mib:.1f}MiB"
    return f"{value:.0f}B"


def _uredis_latency_us_to_ms(value: float) -> float:
    # UCloud CloudMonitor documents uredis_max_rt / uredis_avg_rt in microseconds.
    return value / 1000


def _append_percent_alert(
    alerts: list[UCloudCloudMonitorAlert],
    *,
    key: str,
    title: str,
    metric_label: str,
    value: float | None,
    warn: float,
    critical: float | None = None,
) -> None:
    if value is None:
        return
    if critical is not None and value >= critical:
        alerts.append(
            UCloudCloudMonitorAlert(
                key=f"{key}_critical",
                level="P1",
                title=title,
                body=(
                    f"{metric_label} 当前 {_fmt_percent(value)}，"
                    f"超过 P1 阈值 {_fmt_percent(critical)}。"
                ),
            )
        )
    elif value >= warn:
        alerts.append(
            UCloudCloudMonitorAlert(
                key=f"{key}_warn",
                level="P2",
                title=title,
                body=(
                    f"{metric_label} 当前 {_fmt_percent(value)}，"
                    f"超过 P2 阈值 {_fmt_percent(warn)}。"
                ),
            )
        )


def _append_counter_alert(
    alerts: list[UCloudCloudMonitorAlert],
    *,
    key: str,
    level: str,
    title: str,
    body_label: str,
    value: float | None,
    threshold: float = 0,
) -> None:
    if value is None or value <= threshold:
        return
    alerts.append(
        UCloudCloudMonitorAlert(
            key=key,
            level=level,
            title=title,
            body=f"{body_label} 当前值 {value:g}，超过阈值 {threshold:g}。",
        )
    )


def build_ucloud_udb_alerts(
    snapshot: UCloudUDBMetricSnapshot,
    settings: Settings,
) -> list[UCloudCloudMonitorAlert]:
    alerts: list[UCloudCloudMonitorAlert] = []
    if not snapshot.up:
        return [
            UCloudCloudMonitorAlert(
                key="ucloud_udb_cloudmonitor_failed",
                level="P1",
                title="box-forge UDB CloudMonitor 采集失败",
                body=snapshot.error or "UDB 托管层指标采集失败。",
            )
        ]
    _append_percent_alert(
        alerts,
        key="ucloud_udb_disk_usage",
        title="box-forge UDB 磁盘使用率过高",
        metric_label="UDB 磁盘使用率",
        value=snapshot.latest_value("udb_dbspaceusage"),
        warn=settings.ucloud_udb_alert_disk_usage_warn_percent,
        critical=settings.ucloud_udb_alert_disk_usage_critical_percent,
    )
    _append_percent_alert(
        alerts,
        key="ucloud_udb_memory_usage",
        title="box-forge UDB 内存使用率偏高",
        metric_label="UDB 内存使用率",
        value=snapshot.latest_value("udb_db_mem_usage"),
        warn=settings.ucloud_udb_alert_mem_usage_warn_percent,
    )
    _append_counter_alert(
        alerts,
        key="ucloud_udb_connection_usage_critical",
        level="P1",
        title="box-forge UDB 连接数过高",
        body_label="UDB 连接数",
        value=snapshot.latest_value("udb_db_conns"),
        threshold=settings.ucloud_udb_alert_connection_critical_count,
    )
    if not any(alert.key == "ucloud_udb_connection_usage_critical" for alert in alerts):
        _append_counter_alert(
            alerts,
            key="ucloud_udb_connection_usage_warn",
            level="P2",
            title="box-forge UDB 连接数偏高",
            body_label="UDB 连接数",
            value=snapshot.latest_value("udb_db_conns"),
            threshold=settings.ucloud_udb_alert_connection_warn_count,
        )
    # 事件型计数用窗口 max:错误可能发生在 lookback 窗口前段、最新采样已回落 0,
    # 只看 latest 会让 OOM / 备份失败这类 P1 静默丢失。
    _append_counter_alert(
        alerts,
        key="ucloud_udb_backup_error",
        level="P1",
        title="box-forge UDB 备份失败",
        body_label="UDB 备份失败次数",
        value=snapshot.max_value("udb_db_backup_error_count"),
    )
    _append_counter_alert(
        alerts,
        key="ucloud_udb_ping_error",
        level="P1",
        title="box-forge UDB 存活探测失败",
        body_label="UDB 存活探测失败次数",
        value=snapshot.max_value("udb_db_ping_error_count"),
    )
    _append_counter_alert(
        alerts,
        key="ucloud_udb_oom",
        level="P1",
        title="box-forge UDB OOM",
        body_label="UDB OOM 次数",
        value=snapshot.max_value("udb_oom"),
    )
    return alerts


def build_ucloud_uhost_alerts(
    snapshot: UCloudMetricSnapshot,
    settings: Settings,
) -> list[UCloudCloudMonitorAlert]:
    alerts: list[UCloudCloudMonitorAlert] = []
    if not snapshot.up:
        return [
            UCloudCloudMonitorAlert(
                key="ucloud_uhost_cloudmonitor_failed",
                level="P1",
                title="box-forge UHost CloudMonitor 采集失败",
                body=snapshot.error or "UHost 指标采集失败。",
            )
        ]
    _append_percent_alert(
        alerts,
        key="ucloud_uhost_cpu_usage",
        title="box-forge UHost CPU 使用率过高",
        metric_label="UHost CPU 使用率",
        value=snapshot.latest_value("uhost_cpu_used"),
        warn=settings.ucloud_uhost_alert_cpu_usage_warn_percent,
        critical=settings.ucloud_uhost_alert_cpu_usage_critical_percent,
    )
    _append_percent_alert(
        alerts,
        key="ucloud_uhost_memory_usage",
        title="box-forge UHost 内存使用率过高",
        metric_label="UHost 内存使用率",
        value=snapshot.latest_value("cloudwatch_memory_usage"),
        warn=settings.ucloud_uhost_alert_memory_usage_warn_percent,
        critical=settings.ucloud_uhost_alert_memory_usage_critical_percent,
    )
    _append_percent_alert(
        alerts,
        key="ucloud_uhost_root_disk_usage",
        title="box-forge UHost 系统盘使用率过高",
        metric_label="UHost 系统盘使用率",
        value=snapshot.max_value("cloudwatch_sys_disk_used_per"),
        warn=settings.ucloud_uhost_alert_root_disk_usage_warn_percent,
        critical=settings.ucloud_uhost_alert_root_disk_usage_critical_percent,
    )
    _append_percent_alert(
        alerts,
        key="ucloud_uhost_data_disk_usage",
        title="box-forge UHost 数据盘使用率过高",
        metric_label="UHost 数据盘使用率",
        value=snapshot.max_value("cloudwatch_data_disk_used_per"),
        warn=settings.ucloud_uhost_alert_data_disk_usage_warn_percent,
        critical=settings.ucloud_uhost_alert_data_disk_usage_critical_percent,
    )
    _append_counter_alert(
        alerts,
        key="ucloud_uhost_readonly_disk",
        level="P1",
        title="box-forge UHost 磁盘变为只读",
        body_label="只读磁盘数量",
        value=snapshot.latest_value("cloudwatch_disk_read_only"),
    )
    return alerts


def build_ucloud_umem_alerts(
    snapshot: UCloudMetricSnapshot,
    settings: Settings,
) -> list[UCloudCloudMonitorAlert]:
    alerts: list[UCloudCloudMonitorAlert] = []
    if not snapshot.up:
        return [
            UCloudCloudMonitorAlert(
                key="ucloud_umem_cloudmonitor_failed",
                level="P1",
                title="box-forge UMem CloudMonitor 采集失败",
                body=snapshot.error or "UMem 指标采集失败。",
            )
        ]
    _append_percent_alert(
        alerts,
        key="ucloud_umem_memory_usage",
        title="box-forge UMem 内存使用率过高",
        metric_label="UMem 内存使用率",
        value=snapshot.latest_value("uredis_usage_rate"),
        warn=settings.ucloud_umem_alert_memory_usage_warn_percent,
        critical=settings.ucloud_umem_alert_memory_usage_critical_percent,
    )
    _append_percent_alert(
        alerts,
        key="ucloud_umem_bandwidth_usage",
        title="box-forge UMem 带宽使用率过高",
        metric_label="UMem 带宽使用率",
        value=snapshot.latest_value("uredis_bandwidth_used_ratio"),
        warn=settings.ucloud_umem_alert_bandwidth_usage_warn_percent,
        critical=settings.ucloud_umem_alert_bandwidth_usage_critical_percent,
    )
    latency_us = snapshot.latest_value("uredis_max_rt")
    latency_ms = _uredis_latency_us_to_ms(latency_us) if latency_us is not None else None
    if latency_ms is not None and latency_ms >= settings.ucloud_umem_alert_max_latency_ms:
        alerts.append(
            UCloudCloudMonitorAlert(
                key="ucloud_umem_max_latency",
                level="P2",
                title="box-forge UMem 请求延迟偏高",
                body=(
                    f"UMem 最大请求延迟 {latency_ms:.1f}ms，超过阈值 "
                    f"{settings.ucloud_umem_alert_max_latency_ms:.0f}ms。"
                ),
            )
        )
    slave_sync_state = snapshot.latest_value("uredis_slave_sync_state")
    if slave_sync_state is not None and slave_sync_state <= 0:
        alerts.append(
            UCloudCloudMonitorAlert(
                key="ucloud_umem_slave_sync_state",
                level="P1",
                title="box-forge UMem 主从同步异常",
                body=f"UMem 主从同步状态当前值 {slave_sync_state:g}，请检查 Redis 高可用状态。",
            )
        )
    _append_counter_alert(
        alerts,
        key="ucloud_umem_key_evicted",
        level="P2",
        title="box-forge UMem 出现 key 淘汰",
        body_label="UMem 历史累计逐出 key 总数",
        value=snapshot.latest_value("uredis_key_evicted"),
    )
    return alerts


def build_ucloud_us3_alerts(
    snapshot: UCloudMetricSnapshot,
    settings: Settings,
) -> list[UCloudCloudMonitorAlert]:
    alerts: list[UCloudCloudMonitorAlert] = []
    if not snapshot.up:
        return [
            UCloudCloudMonitorAlert(
                key="ucloud_us3_cloudmonitor_failed",
                level="P1",
                title="box-forge US3 CloudMonitor 采集失败",
                body=snapshot.error or "US3 指标采集失败。",
            )
        ]
    storage = snapshot.latest_value("us3_ufile_bucket_total_storage")
    if storage is not None and storage >= settings.ucloud_us3_alert_total_storage_bytes:
        alerts.append(
            UCloudCloudMonitorAlert(
                key="ucloud_us3_total_storage_warn",
                level="P2",
                title="box-forge US3 存储量偏高",
                body=(
                    f"US3 标准存储量 {_fmt_bytes(storage)}，超过阈值 "
                    f"{_fmt_bytes(settings.ucloud_us3_alert_total_storage_bytes)}。"
                ),
            )
        )
    # 4xx/5xx 是事件型计数:用窗口 max 防「突发在窗口前段、最新回落 0」漏告。
    _append_counter_alert(
        alerts,
        key="ucloud_us3_5xx_error",
        level="P1",
        title="box-forge US3 5xx 错误",
        body_label="US3 5xx 错误次数",
        value=snapshot.max_value("us3_ufile_bucket_5xx_error"),
    )
    _append_counter_alert(
        alerts,
        key="ucloud_us3_4xx_status",
        level="P2",
        title="box-forge US3 4xx 请求偏多",
        body_label="US3 4xx 请求次数",
        value=snapshot.max_value("us3_ufile_bucket_4xx_status"),
        threshold=settings.ucloud_us3_alert_4xx_count,
    )
    return alerts


def build_ucloud_cloudmonitor_alerts(
    snapshot: UCloudMetricSnapshot,
    settings: Settings,
) -> list[UCloudCloudMonitorAlert]:
    if snapshot.product_key == "udb":
        return build_ucloud_udb_alerts(snapshot, settings)
    if snapshot.product_key == "uhost":
        return build_ucloud_uhost_alerts(snapshot, settings)
    if snapshot.product_key == "uredis":
        return build_ucloud_umem_alerts(snapshot, settings)
    if snapshot.product_key == "us3":
        return build_ucloud_us3_alerts(snapshot, settings)
    return []


async def check_ucloud_cloudmonitor_health(ctx: dict[str, Any]) -> dict[str, Any]:
    del ctx
    settings = get_settings()
    if not settings.ucloud_cloudmonitor_alert_enabled or not _cloudmonitor_is_configured(settings):
        return {"status": "disabled", "alerts": 0}

    snapshots = await collect_ucloud_cloudmonitor_metrics(settings=settings, force=True)
    sent = 0
    for snapshot in snapshots:
        key_prefix = f"ucloud_cloudmonitor:{snapshot.product_key}:{snapshot.resource_id}:"
        alerts = build_ucloud_cloudmonitor_alerts(snapshot, settings)
        # 只有该资源本轮整体采到、且没有任何指标查询报错，才把不再告警的指标当成恢复；
        # 报错的指标没有值、不出告警，不能据此清零
        if snapshot.up and not snapshot.metric_errors:
            reset_recovered_alert_cooldowns(key_prefix, (key_prefix + a.key for a in alerts))
        for alert in alerts:
            alert_key = key_prefix + alert.key
            if not _should_send_alert(alert_key, health_check_alert_cooldown(alert.level)):
                continue
            await send_feishu_alert(
                level=alert.level,
                title=alert.title,
                body=f"{snapshot.resource_name or snapshot.resource_id}\n{alert.body}",
                settings=settings,
            )
            sent += 1
            logger.warning(
                "ucloud_cloudmonitor_alert_sent",
                product=snapshot.product_key,
                resource_id=snapshot.resource_id,
                key=alert.key,
                level=alert.level,
                title=alert.title,
            )

    return {"status": "alerted" if sent else "ok", "alerts": sent}


def reset_ucloud_cloudmonitor_state_for_tests() -> None:
    global _last_refresh_monotonic, _last_snapshots
    _last_refresh_monotonic = 0.0
    _last_snapshots = []
