"""共享 helper：入队固定 `_job_id` 的 `backfill_auto_tags` 前先探真实状态。

根因（已实证）：`backfill_auto_tags` 的手动入队（`scripts/enqueue_backfill.py`
`--auto-tags`）与 evolve cron 的定向重扫入队（`app/workers/jobs/auto_tag.py::
evolve_auto_tag_taxonomy`）都用固定 `_job_id="backfill_auto_tags"` 防止手动/
自动重复触发时叠加执行。但 arq 0.28 的 `enqueue_job` 只要**结果键
`arq:result:<job_id>` 仍存在**（上一只任务早已 complete，`keep_result`
默认 3600s）就返回 None——即便当前根本没有任何一只在跑。后果：complete
一小时内不能再手动跑第二次；evolve 的定向重扫若撞上一小时内完成过的
backfill 会被误判"已在跑"而放弃入队，重扫丢失到下一轮。

修法：入队前用 `arq.jobs.Job.status()` 探真实状态——只有
queued / deferred / in_progress 才是真的"有一只在跑"，此时不入队；
complete（需先删掉可能残留的结果键，避免踩上面那个 arq 坑）/ not_found
都正常入队。
"""

from __future__ import annotations

from arq.connections import ArqRedis
from arq.constants import result_key_prefix
from arq.jobs import Job, JobStatus

BACKFILL_AUTO_TAGS_JOB_ID = "backfill_auto_tags"

_RUNNING_STATUSES = (JobStatus.queued, JobStatus.deferred, JobStatus.in_progress)


async def enqueue_backfill_auto_tags(
    arq_pool: ArqRedis, *, dry_run: bool, force_vlm: bool = False
) -> tuple[str, Job | None]:
    """入队固定 `_job_id` 的 `backfill_auto_tags`。

    返回 `("enqueued", job)` 或 `("already_running", None)`。调用方
    （`scripts/enqueue_backfill.py --auto-tags` / `evolve_auto_tag_taxonomy`
    的定向重扫）对 `already_running` 一律视为"正常跳过"而非错误——本来
    就是固定 `_job_id` 防叠的设计意图。

    `force_vlm=True`(词表大改后全量重打)只在为真时才进 job kwargs,默认路径
    的入队载荷与此前完全一致。
    """
    job = Job(BACKFILL_AUTO_TAGS_JOB_ID, arq_pool)
    status = await job.status()
    if status in _RUNNING_STATUSES:
        return "already_running", None

    if status is JobStatus.complete:
        # 清掉残留结果键，否则 arq 0.28 的 enqueue_job 会误判"已排队"返回
        # None（root cause，见模块 docstring）。
        await arq_pool.delete(result_key_prefix + BACKFILL_AUTO_TAGS_JOB_ID)

    if force_vlm:
        enqueued = await arq_pool.enqueue_job(
            "backfill_auto_tags", dry_run, force_vlm=True, _job_id=BACKFILL_AUTO_TAGS_JOB_ID
        )
    else:
        enqueued = await arq_pool.enqueue_job(
            "backfill_auto_tags", dry_run, _job_id=BACKFILL_AUTO_TAGS_JOB_ID
        )
    if enqueued is None:
        # 极小概率竞态：状态探测和 enqueue 之间被别的调用方抢先入队，视同
        # "已在跑"，调用方无需报错。
        return "already_running", None
    return "enqueued", enqueued
