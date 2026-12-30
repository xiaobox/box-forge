"""arq job 函数集合 (子包 façade)。

历史路径 `from app.workers.jobs import X` 仍可用 (8 个 test + settings.py 都这么写);
拆分前 jobs.py 单文件 817 行,split 后按职责分:
  - generation.py:  ping / run_generation / poll_generation / _enqueue_next_poll
  - persist.py:     _finish_with_result / _persist_generated_asset / _upsert_asset_row
                    / _resolve_first_thumbnail_key / _build_input_assets
                    / _build_one_input_asset
  - notify.py:      _publish_running_progress / _publish_transient_upstream_warning
                    / _publish_user_notification / _record_failure / _truncate_error_message
  - backfill.py:    backfill_thumbnails / backfill_card_previews / backfill_derived_acl
                    / backfill_auto_tags(存量打标 + 词表升版定向重扫,一次性 job;
                    命名 backfill 不取 "thumbnails"避免与下面
                    `from app.infra import thumbnails` 建立的
                    `app.workers.jobs.thumbnails` attribute 冲突 —— 测试
                    `mock.patch("app.workers.jobs.thumbnails.X")` 一直走这条 alias)
  - canvas_run.py:  advance_canvas_run(画布运行推进,app/canvas/executor.py)
                    / sweep_canvas_runs(兜底扫描 cron,app/canvas/wake.py)
  - cleanup.py:     cleanup_deleted_asset
  - provider_response_cleanup.py:
                    cleanup_generation_provider_responses
  - ucloud_cost_report.py:
                    report_ucloud_daily_cost
  - auto_tag.py:    auto_tag_asset (persist succeeded 后 best-effort 打标;独立,
                    失败不影响主链路) / evolve_auto_tag_taxonomy (周度 cron 自动
                    纳词:聚合候选 → LLM 裁决 → 硬校验 → 落库 → 定向重扫 → 飞书留痕)

依赖方向单向: generation → persist → notify;backfill / cleanup / auto_tag 独立。

新增 job 函数:进对应子模块,然后在本文件 re-export (让 settings.py /
arq functions 列表 + 测试 import 都不需要改 path)。
"""

from __future__ import annotations

# 历史 alias:旧 jobs.py 顶层 `from app.infra import thumbnails` 建立的
# `app.workers.jobs.thumbnails` 属性。8 个测试用 `mock.patch(
# "app.workers.jobs.thumbnails.resize_image_to_jpeg")` 走的就是这条 alias,
# patch 实际改的是 `app.infra.thumbnails` module singleton 的属性,自然
# 影响 persist.py / backfill.py 内 `from app.infra import thumbnails` 拿到的同一个 obj。
from app.infra import thumbnails

# 同上 `_jobs.download_url_to_bytes` 给 persist.py 用,测试 monkeypatch
# `app.workers.jobs.download_url_to_bytes` 时下次 lookup 拿到 mock。
from app.infra.http_download import download_url_to_bytes

# 同上,保留 `app.workers.jobs.alert_generation_failed` patch path 给测试。
# 子模块用 `_jobs.alert_generation_failed` 通过 façade attribute 访问,
# patch 时下次 lookup 拿到 mock。
from app.observability.error_alerts import alert_generation_failed
from app.observability.logging import get_logger
from app.observability.ucloud_cost_report import report_ucloud_daily_cost

# 旧 jobs.py 顶层 `_log = get_logger(__name__)` alias。测试 patch
# `app.workers.jobs._log` 期望它存在。
# 必须**在子模块 import 之前**定义,让子模块 import 期间通过
# `app.workers.jobs._log` 拿到的是同一个对象;否则 mock.patch 拦不住。
# 子模块内部访问方式:`from app.workers import jobs as _jobs;
# _jobs._log.warning(...)` —— 用 module attribute lookup,patch 替换
# `__init__._log` 时下次 lookup 自动看到 mock。
_log = get_logger("app.workers.jobs")

from .auto_tag import auto_tag_asset, evolve_auto_tag_taxonomy  # noqa: E402
from .backfill import (  # noqa: E402
    backfill_auto_tags,
    backfill_card_previews,
    backfill_derived_acl,
    backfill_thumbnails,
)
from .canvas_run import advance_canvas_run, sweep_canvas_runs  # noqa: E402
from .canvas_templates import (  # noqa: E402
    cleanup_canvas_template_assets,
    sweep_canvas_template_orphans,
)
from .cleanup import cleanup_deleted_asset  # noqa: E402
from .cleanup_toolkit import cleanup_toolkit_sprite_runs  # noqa: E402
from .generation import ping, poll_generation, run_generation  # noqa: E402
from .notify import (  # noqa: E402
    _publish_user_notification,
    _record_failure,
)
from .persist import (  # noqa: E402
    _finish_with_result,
    _persist_generated_asset,
    _upsert_asset_row,
)
from .provider_response_cleanup import (  # noqa: E402
    cleanup_generation_provider_responses,
    weekly_cleanup_generation_provider_responses,
)

__all__ = [
    "_finish_with_result",
    "_log",
    "_persist_generated_asset",
    "_publish_user_notification",
    "_record_failure",
    "_upsert_asset_row",
    "advance_canvas_run",
    "alert_generation_failed",
    "auto_tag_asset",
    "backfill_auto_tags",
    "backfill_card_previews",
    "backfill_derived_acl",
    "backfill_thumbnails",
    "cleanup_canvas_template_assets",
    "cleanup_deleted_asset",
    "cleanup_generation_provider_responses",
    "cleanup_toolkit_sprite_runs",
    "download_url_to_bytes",
    "evolve_auto_tag_taxonomy",
    "ping",
    "poll_generation",
    "report_ucloud_daily_cost",
    "run_generation",
    "sweep_canvas_runs",
    "sweep_canvas_template_orphans",
    "thumbnails",
    "weekly_cleanup_generation_provider_responses",
]
