"""MockVideoProvider 测试。"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.infra.thumbnails import extract_video_first_frame_jpeg
from app.providers import mock_video
from app.providers.base import GenerationRequest, ProviderResult, ProviderTask
from app.providers.mock_video import MockVideoProvider


def _request() -> GenerationRequest:
    return GenerationRequest(
        generation_id="g-1",
        kind="text_to_video",
        model_id="mock/video",
        prompt="a flying box",
        params={"n": 1},
        input_assets=[],
    )


@pytest.mark.asyncio
async def test_generate_returns_provider_task_with_external_id() -> None:
    p = MockVideoProvider()
    task = await p.generate(_request())

    assert isinstance(task, ProviderTask)
    assert task.external_id.startswith("mock-vid-")


@pytest.mark.asyncio
async def test_fetch_status_running_then_succeeded(monkeypatch: pytest.MonkeyPatch) -> None:
    # provider 用 wall clock 判完成（external_id 里编码启动秒 + fetch 时算 elapsed），
    # 原本只能 `await asyncio.sleep(3.2)` 真等模拟时长。改成推进受控时钟：同一个 task
    # 的 running → succeeded 转换和全部断言原样保留，只是不再空等 3 秒。
    #
    # 不缩短 _SIMULATED_DURATION_SECONDS 是因为 external_id 的时间戳是秒级截断，
    # 小 duration 会让第一次 fetch 随机落进 succeeded，"running" 断言变成偶发失败。
    now = 1_000_000.0
    monkeypatch.setattr(mock_video, "time", SimpleNamespace(time=lambda: now))

    p = MockVideoProvider()
    task = await p.generate(_request())

    # 立即 fetch：应是 running
    s1 = await p.fetch_status(task.external_id)
    assert s1.state == "running"
    assert s1.result is None
    assert s1.progress is not None and 0.0 <= s1.progress < 1.0

    # 推过模拟时长再 fetch
    now += 3.2
    s2 = await p.fetch_status(task.external_id)
    assert s2.state == "succeeded"
    assert s2.result is not None and isinstance(s2.result, ProviderResult)
    assert len(s2.result.assets) == 1
    asset = s2.result.assets[0]
    assert asset.mime_type == "video/mp4"
    assert isinstance(asset.bytes_or_url, bytes) and len(asset.bytes_or_url) > 0
    assert asset.bytes_or_url[4:8] == b"ftyp"
    assert asset.duration_seconds == 3.0
    assert extract_video_first_frame_jpeg(asset.bytes_or_url).startswith(b"\xff\xd8")


@pytest.mark.asyncio
async def test_fetch_status_unknown_external_id_raises() -> None:
    p = MockVideoProvider()
    with pytest.raises(ValueError, match="invalid external_id"):
        await p.fetch_status("not-a-valid-id")


@pytest.mark.asyncio
async def test_cancel_raises_not_implemented() -> None:
    p = MockVideoProvider()
    with pytest.raises(NotImplementedError):
        await p.cancel("anything")


def test_supports_text_to_video_only() -> None:
    p = MockVideoProvider()
    assert p.supports == {"text_to_video"}
    assert p.name == "mock_video"
    assert p.is_async is True
