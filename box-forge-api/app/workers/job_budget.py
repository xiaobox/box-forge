"""arq 单个 job 的时间上限，以及 run_generation 留给「调模型 + 重试」的预算。

arq 到 job_timeout 直接取消 job：同步任务此时既没有结果也没有外部任务号，只能停在
running，等卡死扫描（30 分钟）回收，期间一直占着用户的一个并发名额。所以调模型和
重试必须在预算内收尾，给保存结果（上传对象存储、生成缩略图）留出余量。

为保存结果预留 60 秒，剩余预算不足时不再重试。
预算只限制模型调用，保存阶段仍受 job_timeout 限制。

单次请求最长的是 gpt-image 高画质 600s，预算要放得下一次完整请求再加准备阶段，
test_provider_stage_budget_fits_longest_single_request 守着。
"""

from __future__ import annotations

JOB_TIMEOUT_SECONDS = 900
PERSIST_RESERVE_SECONDS = 60
PROVIDER_STAGE_BUDGET_SECONDS = JOB_TIMEOUT_SECONDS - PERSIST_RESERVE_SECONDS
MIN_RETRY_WINDOW_SECONDS = 60
