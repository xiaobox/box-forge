"""异步生成的轮询总超时：poll_generation 判超时、卡死扫描判卡死共用这一处。"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import timedelta

from app.settings import Settings

# 卡死扫描对「正在轮询」的任务在轮询总超时之外再宽限的时间。poll_generation 看到出片
# 就落库，即使已过轮询超时，所以最晚一次落库发生在「超时后的第一次轮询」：前一跳在
# 超时前一刻开跑，状态查询返回 running 后再等一跳退避，下一跳开跑、看到出片，再跑满
# 一个 job。最坏情形是 Gemini Omni 视频编辑（状态查询超时最长 300s）：
#   300s 查询 + 60s 退避（video_poll_max_delay_seconds）+ 900s job（job_timeout）
#   = 1260s = 21 分钟
# ucloud 视频 / 可灵查询超时 60s，最坏 17 分钟。取 25 分钟，留约 4 分钟给队列等待与
# 时钟误差。改任何一项（查询超时 / 退避上限 / job_timeout）都要重算，
# test_poll_stuck_buffer_covers_the_last_poll_job 会卡住。
POLL_STUCK_BUFFER = timedelta(minutes=25)


@dataclass(frozen=True)
class PollTimeouts:
    default_minutes: int
    by_kind: Mapping[str, int]

    def for_kind(self, kind: str) -> int:
        return self.by_kind.get(kind, self.default_minutes)


def poll_timeouts(settings: Settings) -> PollTimeouts:
    """视频等异步任务按 video_poll_timeout_minutes；有专属超时的 kind 在 by_kind 里覆盖。"""
    return PollTimeouts(
        default_minutes=int(settings.video_poll_timeout_minutes),
        by_kind={"digital_human": int(settings.digital_human_poll_timeout_minutes)},
    )
