"""使用可寻址文件通过 ffmpeg 处理视频，兼容 moov 位于文件尾部的 MP4。"""

from __future__ import annotations

import asyncio
import json
import math
import subprocess
import tempfile
import threading
import time
from pathlib import Path

INLINE_MAX_BYTES = 20 * 1024 * 1024
# MP4 和 MOV 容器可以直接内联。
PASSTHROUGH_MIME_TYPES = frozenset({"video/mp4", "video/quicktime"})
OUTPUT_MIME_TYPE = "video/mp4"
FFMPEG_TIMEOUT_SECONDS = 180
FFPROBE_TIMEOUT_SECONDS = 30
_CANCEL_POLL_SECONDS = 0.005
# （短边上限, CRF, 音频码率）：第一档压进上限就停
TIERS: tuple[tuple[int, int, str], ...] = ((720, 28, "64k"), (480, 32, "48k"), (360, 36, "32k"))


class VideoUnreadable(ValueError):  # noqa: N818
    """视频读不出来（不是视频、文件损坏）。"""


class VideoTooLarge(ValueError):  # noqa: N818
    """压到最低一档仍超过内联上限。"""


class VideoDurationInvalid(ValueError):  # noqa: N818
    """实际时长未知、非有限值或不在 1–120 秒内。"""


class VideoToolError(RuntimeError):
    """探测／转码工具超时、被信号杀掉或起不来：环境问题，不是文件坏了。"""


class _PreparationCancelledError(Exception):
    """异步调用方已取消；同步线程终止并回收子进程后用此异常退出。"""


def _check_cancelled(cancel_event: threading.Event | None) -> None:
    if cancel_event is not None and cancel_event.is_set():
        raise _PreparationCancelledError


class _PreparationPool:
    def __init__(self, concurrency: int) -> None:
        self.semaphore = asyncio.Semaphore(concurrency)
        self.users = 0

    async def prepare(self, src: Path, mime_type: str) -> tuple[bytes, str]:
        self.users += 1
        try:
            # 等待名额不用线程；排队取消后不会留下稍后才启动的同步任务。
            async with self.semaphore:
                cancel_event = threading.Event()
                task = asyncio.create_task(
                    asyncio.to_thread(
                        prepare_video_for_inline, src, mime_type, cancel_event=cancel_event
                    )
                )
                try:
                    return await asyncio.shield(task)
                except asyncio.CancelledError:
                    # 信号让同步线程尽快 kill/reap 子进程，不会拖过 provider 的840秒
                    # 预算并撞上 ARQ900秒的第二次取消。反复取消也须等实际回收完毕，
                    # 然后才让上层 TemporaryDirectory 清理输入并释放 CPU 名额。
                    cancel_event.set()
                    while not task.done():
                        try:
                            await asyncio.shield(task)
                        except asyncio.CancelledError:
                            continue
                        except Exception:
                            break
                    if not task.cancelled():
                        task.exception()  # 取消优先；取走工作异常，避免未取回异常日志。
                    raise
        finally:
            self.users -= 1


# ARQ worker 每进程只有一个事件循环；所有模型实例共用此池。测试的新事件循环
# 只可在旧池完全空闲时替换池；不支持同进程跨多个并行事件循环提交预处理。
_preparation_concurrency = 1
_preparation_pool: _PreparationPool | None = None
_preparation_loop: asyncio.AbstractEventLoop | None = None


def configure_video_preparation(concurrency: int) -> None:
    """启动时由 provider factory 配置；重复构造 registry 不重建正在使用的池。"""
    global _preparation_concurrency, _preparation_pool, _preparation_loop
    if not 1 <= concurrency <= 4:
        raise ValueError("video_preparation_concurrency must be between 1 and 4")
    if concurrency == _preparation_concurrency:
        return
    if _preparation_pool is not None and _preparation_pool.users:
        raise RuntimeError("cannot reconfigure video preparation while work is pending")
    _preparation_concurrency = concurrency
    _preparation_pool = None
    _preparation_loop = None


async def prepare_video_for_inline_async(src: Path, mime_type: str) -> tuple[bytes, str]:
    """下载完成后进入进程共享 CPU 名额；模型网络请求不占名额。"""
    global _preparation_pool, _preparation_loop
    loop = asyncio.get_running_loop()
    if _preparation_pool is None or _preparation_loop is not loop:
        if _preparation_pool is not None and _preparation_pool.users:
            raise RuntimeError("video preparation requires one active event loop per process")
        _preparation_pool = _PreparationPool(_preparation_concurrency)
        _preparation_loop = loop
    return await _preparation_pool.prepare(src, mime_type)


def _run_tool(
    cmd: list[str], timeout: float, *, cancel_event: threading.Event | None = None
) -> subprocess.CompletedProcess[bytes]:
    tool = cmd[0]
    _check_cancelled(cancel_event)
    try:
        if cancel_event is None:
            proc = subprocess.run(cmd, capture_output=True, timeout=timeout, check=False)  # noqa: S603
        else:
            # communicate 负责排空 PIPE，短轮询同时守工具超时与调用方取消。
            # 取消／超时都先 kill，再 communicate 回收；线程完成才允许清理输入。
            with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as child:  # noqa: S603
                deadline = time.monotonic() + timeout
                try:
                    while True:
                        _check_cancelled(cancel_event)
                        remaining = deadline - time.monotonic()
                        if remaining <= 0:
                            raise subprocess.TimeoutExpired(cmd, timeout)
                        try:
                            stdout, stderr = child.communicate(
                                timeout=min(_CANCEL_POLL_SECONDS, remaining)
                            )
                        except subprocess.TimeoutExpired:
                            continue
                        proc = subprocess.CompletedProcess(cmd, child.returncode, stdout, stderr)
                        break
                except BaseException:
                    if child.poll() is None:
                        child.kill()
                    child.communicate()
                    raise
    except subprocess.TimeoutExpired as exc:
        raise VideoToolError(f"{tool} timed out after {timeout}s") from exc
    except OSError as exc:
        raise VideoToolError(f"{tool} could not start: {exc}") from exc
    if proc.returncode < 0:
        raise VideoToolError(f"{tool} killed by signal {-proc.returncode}")
    if proc.returncode != 0:
        raise VideoUnreadable(proc.stderr[-300:].decode("utf-8", "replace"))
    return proc


def _probe_video(src: Path, *, cancel_event: threading.Event | None = None) -> None:
    proc = _run_tool(
        [
            "ffprobe",
            "-v",
            "error",
            "-threads",
            "1",
            "-show_entries",
            "format=duration:stream=codec_type,duration:stream_disposition=attached_pic",
            "-of",
            "json",
            str(src),
        ],
        FFPROBE_TIMEOUT_SECONDS,
        cancel_event=cancel_event,
    )
    try:
        data = json.loads(proc.stdout)
    except (ValueError, UnicodeDecodeError) as exc:
        raise VideoUnreadable("ffprobe returned invalid JSON") from exc
    if not isinstance(data, dict):
        raise VideoUnreadable("ffprobe returned invalid metadata")
    streams = data.get("streams")
    videos = [
        stream
        for stream in (streams if isinstance(streams, list) else [])
        if isinstance(stream, dict)
        and stream.get("codec_type") == "video"
        and isinstance(stream.get("disposition", {}), dict)
        and stream.get("disposition", {}).get("attached_pic", 0) == 0
    ]
    if not videos:
        raise VideoUnreadable("file has no non-cover video stream")
    # 容器时长兼容 WebM 等没有 stream.duration 的格式；有视频流时长时一起核对，
    # 每个已知时长都守边界，防止短音轨或不一致的容器元数据掩盖超长画面。
    format_data = data.get("format")
    raw_durations = [stream.get("duration") for stream in videos]
    if isinstance(format_data, dict):
        raw_durations.append(format_data.get("duration"))
    durations: list[float] = []
    for value in raw_durations:
        if value is None or value == "N/A":
            continue
        try:
            duration = float(value)
        except (ValueError, TypeError) as exc:
            raise VideoDurationInvalid("video duration is unknown") from exc
        if not math.isfinite(duration):
            raise VideoDurationInvalid("video duration is not finite")
        durations.append(duration)
    if not durations or any(not 1 <= duration <= 120 for duration in durations):
        raise VideoDurationInvalid("video duration must be between 1 and 120 seconds")


def _scale_filter(short_side: int) -> str:
    """短边不超过 short_side、不放大；两边都取偶数（yuv420p 的 H.264 不收奇数边）。"""
    even_w = f"trunc(min({short_side},iw)/2)*2"
    even_h = f"trunc(min({short_side},ih)/2)*2"
    return f"scale='if(gt(iw,ih),-2,{even_w})':'if(gt(iw,ih),{even_h},-2)'"


def _transcode(
    src: Path,
    dst: Path,
    short_side: int,
    crf: int,
    audio_bitrate: str,
    *,
    cancel_event: threading.Event | None = None,
) -> None:
    cmd = [
        "ffmpeg",
        "-nostdin",
        "-v",
        "error",
        "-y",
        "-threads",
        "1",  # 输入侧解码线程
        "-filter_threads",
        "1",
        "-filter_complex_threads",
        "1",
        "-i",
        str(src),
        # 第一条不是封面图的画面流 + 第一条音轨（没有音轨也行）
        "-map",
        "0:V:0",
        "-map",
        "0:a:0?",
        "-vf",
        _scale_filter(short_side),
        "-c:v",
        "libx264",
        "-threads",
        "1",  # 输出侧编码线程（同时限制音频编码）
        "-preset",
        "veryfast",
        "-crf",
        str(crf),
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        audio_bitrate,
        "-movflags",
        "+faststart",
        str(dst),
    ]
    _run_tool(cmd, FFMPEG_TIMEOUT_SECONDS, cancel_event=cancel_event)


def prepare_video_for_inline(
    src: Path,
    mime_type: str,
    *,
    max_bytes: int = INLINE_MAX_BYTES,
    cancel_event: threading.Event | None = None,
) -> tuple[bytes, str]:
    """返回（字节, MIME）。够小且是 MP4 / MOV 的原样返回；否则逐档转码成 MP4，第一档压进
    max_bytes 就停；最低一档还超限抛 VideoTooLarge。所有文件都先复核真实视频流与时长。"""
    _probe_video(src, cancel_event=cancel_event)
    _check_cancelled(cancel_event)
    if src.stat().st_size <= max_bytes and mime_type in PASSTHROUGH_MIME_TYPES:
        return src.read_bytes(), mime_type
    with tempfile.TemporaryDirectory(prefix="box-inline-") as tmp:
        dst = Path(tmp) / "out.mp4"
        for short_side, crf, audio_bitrate in TIERS:
            _check_cancelled(cancel_event)
            _transcode(src, dst, short_side, crf, audio_bitrate, cancel_event=cancel_event)
            _check_cancelled(cancel_event)
            if dst.stat().st_size <= max_bytes:
                return dst.read_bytes(), OUTPUT_MIME_TYPE
    raise VideoTooLarge(f"video still over {max_bytes} bytes after the smallest tier")
