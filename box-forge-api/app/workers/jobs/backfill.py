"""thumbnail backfill — one-shot job 给历史 asset 补缩略图。独立,不被其他模块调用。"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable, Coroutine
from dataclasses import dataclass
from datetime import timedelta
from typing import TYPE_CHECKING, Any

import httpx
from sqlalchemy import and_, func, or_, select

from app.infra import thumbnails
from app.models import Asset, Generation
from app.observability.feishu_alerter import send_feishu_alert
from app.services.auto_tag_service import TRANSIENT_HTTP_4XX
from app.services.embed_service import build_document, embed_texts

# 用 `from app.workers import jobs as _jobs; _jobs._log` 而非顶层 alias —— 测试
# `mock.patch("app.workers.jobs._log")` 替换 façade `_log` 属性时,子模块通过
# attribute lookup 看到最新值,patch 才能拦截。详 __init__.py `_log` 注释。
from app.workers import jobs as _jobs

if TYPE_CHECKING:
    from app.services.auto_tag_service import AutoTagResult, AutoTagUpstreamRejected
    from app.services.auto_tag_taxonomy import TaxonomyView
    from app.settings import Settings


async def backfill_thumbnails(ctx: dict[str, Any], dry_run: bool = False) -> dict[str, Any]:
    """One-shot job: fill thumbnail_storage_key for existing assets that have none.

    Idempotent: already-backfilled assets are excluded by the SQL WHERE filter
    before the loop runs (thumbnail_storage_key IS NULL).
    dry_run=True: helpers run (to count ok), but no storage write or DB update.
    Progress is logged every 50 processed assets.
    Single-asset failure only warns and continues.
    """
    storage = ctx["storage"]
    session_factory = ctx["session_factory"]
    processed = ok = fail = 0

    async with session_factory() as session:
        rows = await session.execute(
            select(Asset).where(
                Asset.thumbnail_storage_key.is_(None),
                Asset.deleted_at.is_(None),
            )
        )
        for asset in rows.scalars():
            processed += 1
            try:
                blob = await storage.get_object_bytes(asset.storage_key)
                if asset.kind == "image":
                    thumb = await asyncio.to_thread(thumbnails.resize_image_to_jpeg, blob)
                else:
                    thumb = await asyncio.to_thread(thumbnails.extract_video_first_frame_jpeg, blob)
                thumb_key = f"{asset.storage_key.rsplit('.', 1)[0]}.thumb.jpg"
                if not dry_run:
                    await storage.put_object_bytes(thumb_key, thumb, "image/jpeg")
                    asset.thumbnail_storage_key = thumb_key
                ok += 1
            except (ValueError, RuntimeError, TimeoutError) as exc:
                _jobs._log.warning(
                    "backfill_thumb_generate_failed",
                    asset_id=str(asset.id),
                    kind=asset.kind,
                    error_type=type(exc).__name__,
                    error=str(exc)[:512],
                )
                fail += 1
            except Exception as exc:
                _jobs._log.warning(
                    "backfill_thumb_persist_failed",
                    asset_id=str(asset.id),
                    error_type=type(exc).__name__,
                    error=str(exc)[:512],
                )
                fail += 1
            await asyncio.sleep(0.05)
            if processed % 50 == 0:
                # 分批 commit(mirror backfill_card_previews):串行批量逼近 arq
                # job_timeout 被 kill 重试时,已 commit 的进度不丢、下轮 WHERE
                # (thumbnail_storage_key IS NULL)自动跳过,避免全量重下重编。
                # session expire_on_commit=False,commit 后已迭代对象仍有效。
                if not dry_run:
                    await session.commit()
                _jobs._log.info(
                    "backfill_thumb_progress",
                    processed=processed,
                    ok=ok,
                    fail=fail,
                    dry_run=dry_run,
                )
        if not dry_run:
            await session.commit()

    _jobs._log.info(
        "backfill_thumb_done",
        processed=processed,
        ok=ok,
        fail=fail,
        dry_run=dry_run,
    )
    return {"processed": processed, "ok": ok, "fail": fail}


async def backfill_card_previews(ctx: dict[str, Any], dry_run: bool = False) -> dict[str, Any]:
    """One-shot job: 给历史 generated image/video asset 补 900px WebP card preview。

    scope(设计 §7.1):source='generated' AND kind IN (image,video) AND card NULL
    AND 未软删。upload / audio / 已有 card 由 WHERE 过滤排除。
    幂等:重复 put 同 deterministic key 可接受。视频走 mjpeg 抽帧 → PIL 转 WebP
    (不让 ffmpeg 直出,见 §6.3)。
    原图缺失(get_object_bytes 抛)记 missing_original 继续,不计 failed。
    dry_run=True:helper 仍跑(算 generated),但不写 storage / DB。
    """
    storage = ctx["storage"]
    session_factory = ctx["session_factory"]
    processed = generated = missing_original = failed = 0

    async with session_factory() as session:
        rows = await session.execute(
            select(Asset).where(
                Asset.card_preview_storage_key.is_(None),
                Asset.deleted_at.is_(None),
                Asset.source == "generated",
                Asset.kind.in_(("image", "video")),
            )
        )
        for asset in rows.scalars():
            processed += 1
            try:
                blob = await storage.get_object_bytes(asset.storage_key)
            except Exception as exc:
                _jobs._log.warning(
                    "backfill_card_missing_original",
                    asset_id=str(asset.id),
                    storage_key=asset.storage_key,
                    error_type=type(exc).__name__,
                    error=str(exc)[:512],
                )
                missing_original += 1
                await asyncio.sleep(0.05)
                continue
            try:
                if asset.kind == "image":
                    card = await asyncio.to_thread(thumbnails.resize_image_to_webp, blob)
                else:
                    card = await asyncio.to_thread(thumbnails.extract_video_first_frame_webp, blob)
                card_key = f"{asset.storage_key.rsplit('.', 1)[0]}.card.webp"
                if not dry_run:
                    await storage.put_object_bytes(card_key, card, "image/webp")
                    asset.card_preview_storage_key = card_key
                generated += 1
            except Exception as exc:
                _jobs._log.warning(
                    "backfill_card_generate_failed",
                    asset_id=str(asset.id),
                    kind=asset.kind,
                    error_type=type(exc).__name__,
                    error=str(exc)[:512],
                )
                failed += 1
            await asyncio.sleep(0.05)
            if processed % 50 == 0:
                # 分批 commit:WebP 编码 + 视频抽帧比 thumb 重,~430 资产串行可能逼近
                # arq job_timeout(900s)。一旦超时被 kill 重试,已 commit 的进度不丢、
                # 下轮 WHERE 自动跳过(card key 已写),避免全量重新下载 + 重编码。
                # session expire_on_commit=False,commit 后已迭代对象仍有效,无 N+1。
                if not dry_run:
                    await session.commit()
                _jobs._log.info(
                    "backfill_card_progress",
                    processed=processed,
                    generated=generated,
                    missing_original=missing_original,
                    failed=failed,
                    dry_run=dry_run,
                )
        if not dry_run:
            await session.commit()

    _jobs._log.info(
        "backfill_card_done",
        processed=processed,
        generated=generated,
        missing_original=missing_original,
        failed=failed,
        dry_run=dry_run,
    )
    return {
        "processed": processed,
        "generated": generated,
        "missing_original": missing_original,
        "failed": failed,
    }


async def backfill_derived_acl(ctx: dict[str, Any], *, dry_run: bool = False) -> dict[str, Any]:
    """One-shot job:给存量派生图(thumb/card)补 `public-read` ACL。

    上线 `BOX_FORGE_MEDIA_DERIVED_PUBLIC_READ=true` 前跑一遍,让历史生成的
    thumbnail/card 对象也变成稳定直链(新产物由 persist.py 的 put_object_bytes
    一步到位,不需要这个 job)。扫全部未软删 asset 里非空的
    thumbnail_storage_key / card_preview_storage_key,逐个调用
    `storage.set_object_public_read`。串行 + 每条 `asyncio.sleep(0.05)`
    节流(mirror backfill_thumbnails),单对象失败仅 warn 继续。
    dry_run=True:只计数,不调用 set_object_public_read。
    """
    storage = ctx["storage"]
    session_factory = ctx["session_factory"]
    processed = failed = 0

    async with session_factory() as session:
        rows = await session.execute(
            select(Asset.thumbnail_storage_key, Asset.card_preview_storage_key).where(
                Asset.deleted_at.is_(None),
            )
        )
        keys: list[str] = []
        for thumb_key, card_key in rows.all():
            if thumb_key:
                keys.append(thumb_key)
            if card_key:
                keys.append(card_key)

    for key in keys:
        processed += 1
        if not dry_run:
            try:
                await storage.set_object_public_read(key)
            except Exception as exc:
                _jobs._log.warning(
                    "backfill_derived_acl_failed",
                    storage_key=key,
                    error_type=type(exc).__name__,
                    error=str(exc)[:512],
                )
                failed += 1
        await asyncio.sleep(0.05)
        if processed % 50 == 0:
            _jobs._log.info(
                "backfill_derived_acl_progress",
                processed=processed,
                failed=failed,
                dry_run=dry_run,
            )

    _jobs._log.info(
        "backfill_derived_acl_done",
        processed=processed,
        failed=failed,
        dry_run=dry_run,
    )
    return {"processed": processed, "failed": failed, "dry_run": dry_run}


BACKFILL_AUTO_TAGS_BATCH_LIMIT = 500
# job 内预算,远低于注册处 timeout=1800(app/workers/settings.py)与默认 job_timeout=900:
# 到点本轮主动收尾、照旧续跑,而不是被 TimeoutError 杀掉(job 失败 → 无续跑 → 补扫停摆)。
BACKFILL_AUTO_TAGS_TIME_BUDGET_SECONDS = 600
# 远程调用(VLM / embeddings)对 429 / 408 / 5xx / 网络错误在调用侧带退避重试:
# 1s → 2s → 4s(封顶 8s),响应带 Retry-After 秒数且 ≤30 时优先按它等。生产 v2.0.2
# 并发 48 撞网关 qwen3-vl-flash ~5 次/秒限流,429 风暴让 failed 逐轮 4→169→358→500,
# 调用侧不退避就等于把整轮都白扔给下一轮。
BACKFILL_REMOTE_MAX_ATTEMPTS = 4
BACKFILL_REMOTE_BACKOFF_CAP_SECONDS = 8
BACKFILL_REMOTE_RETRY_AFTER_MAX_SECONDS = 30
# 零进展且全是瞬时失败的续跑退避:60s × 2^stall_streak 封顶 900s(60/120/240/480/900),
# 连续 BACKFILL_MAX_STALL_STREAK 轮零进展才真停并告警。
BACKFILL_MAX_STALL_STREAK = 6
BACKFILL_STALL_BACKOFF_BASE_SECONDS = 60
BACKFILL_STALL_BACKOFF_CAP_SECONDS = 900


def _retry_after_seconds(response: httpx.Response) -> int | None:
    raw = (response.headers.get("Retry-After") or "").strip()
    if not raw.isdigit():
        return None
    seconds = int(raw)
    return seconds if seconds <= BACKFILL_REMOTE_RETRY_AFTER_MAX_SECONDS else None


def _retry_sleep_seconds(exc: Exception, attempt: int) -> int | None:
    """瞬时错误(429 / 408 / 5xx / 网络)返回本次退避秒数;永久错误返回 None 表示不重试。"""
    if isinstance(exc, httpx.HTTPStatusError):
        status = exc.response.status_code
        if status < 500 and status not in TRANSIENT_HTTP_4XX:
            return None
        retry_after = _retry_after_seconds(exc.response)
        if retry_after is not None:
            return retry_after
    elif not isinstance(exc, httpx.TransportError):
        return None
    return min(1 << (attempt - 1), BACKFILL_REMOTE_BACKOFF_CAP_SECONDS)


async def _call_with_backoff[T](op: Callable[[], Awaitable[T]], *, asset_id: str, stage: str) -> T:
    """远程调用对瞬时错误最多 BACKFILL_REMOTE_MAX_ATTEMPTS 次带退避重试。

    `AutoTagUpstreamRejected`(明确的素材错误) / `EmbedRejected`与其它异常不在捕获之列,
    原样上抛;重试耗尽时抛最后一次的异常,由调用方按既有 failed 语义留 NULL。
    """
    attempt = 1
    while True:
        try:
            return await op()
        except (httpx.HTTPStatusError, httpx.TransportError) as exc:
            sleep_seconds = _retry_sleep_seconds(exc, attempt)
            if sleep_seconds is None or attempt >= BACKFILL_REMOTE_MAX_ATTEMPTS:
                raise
            _jobs._log.warning(
                "backfill_remote_retry",
                asset_id=asset_id,
                stage=stage,
                attempt=attempt,
                status_code=(
                    exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else None
                ),
                error_type=type(exc).__name__,
                sleep_seconds=sleep_seconds,
            )
            await asyncio.sleep(sleep_seconds)
            attempt += 1


def _stall_defer_seconds(stall_streak: int) -> int:
    return min(
        BACKFILL_STALL_BACKOFF_BASE_SECONDS << max(stall_streak, 0),
        BACKFILL_STALL_BACKOFF_CAP_SECONDS,
    )


@dataclass(slots=True)
class _RemoteOutcome:
    """一条资产纯远程阶段(取缩略图 → VLM → 向量)的结果,只装普通值,不碰 session / ORM。"""

    tag_result: AutoTagResult | None = None
    rejected: AutoTagUpstreamRejected | None = None
    error: Exception | None = None
    embedding: list[float] | None = None
    embed_error: Exception | None = None


async def _embed_into(
    outcome: _RemoteOutcome,
    settings: Settings,
    *,
    asset_id: str,
    caption: str | None,
    keywords: list[str],
    tags: list[str],
    prompt: str,
) -> None:
    try:
        document = build_document(caption, keywords, tags, prompt)
        vectors = await _call_with_backoff(
            lambda: embed_texts(settings, [document]), asset_id=asset_id, stage="embed"
        )
        outcome.embedding = vectors[0]
    except Exception as exc:
        outcome.embed_error = exc


async def _tag_remotely(
    settings: Settings,
    taxonomy: TaxonomyView,
    storage: Any,
    *,
    asset_id: str,
    thumb_key: str,
    prompt: str,
) -> _RemoteOutcome:
    """取缩略图 → VLM 打标 → 顺带算向量。异常一律装进结果对象,gather 永不因单条中断兄弟。"""
    from app.services.auto_tag_service import AutoTagUpstreamRejected, tag_asset_content

    outcome = _RemoteOutcome()
    try:
        blob = await storage.get_object_bytes(thumb_key)
        result = await _call_with_backoff(
            lambda: tag_asset_content(settings, taxonomy, prompt=prompt, thumb_bytes=blob),
            asset_id=asset_id,
            stage="vlm",
        )
    except AutoTagUpstreamRejected as exc:
        outcome.rejected = exc
        return outcome
    except Exception as exc:
        outcome.error = exc
        return outcome
    outcome.tag_result = result
    await _embed_into(
        outcome,
        settings,
        asset_id=asset_id,
        caption=result.caption,
        keywords=result.keywords,
        tags=result.tags,
        prompt=prompt,
    )
    return outcome


async def _embed_remotely(
    settings: Settings,
    *,
    asset_id: str,
    caption: str | None,
    keywords: list[str],
    tags: list[str],
    prompt: str,
) -> _RemoteOutcome:
    outcome = _RemoteOutcome()
    await _embed_into(
        outcome,
        settings,
        asset_id=asset_id,
        caption=caption,
        keywords=keywords,
        tags=tags,
        prompt=prompt,
    )
    return outcome


def _close_case(asset: Asset, taxonomy_version: int) -> None:
    """永久素材错误(尺寸预检 / VLM 明确拒绝)写空标签,退出"未打标"谓词。"""
    asset.auto_tags = []
    asset.auto_tag_taxonomy_version = taxonomy_version
    asset.auto_tag_suggested = None
    asset.keywords = []


async def backfill_auto_tags(
    ctx: dict[str, Any],
    dry_run: bool = False,
    stall_streak: int = 0,
    force_vlm: bool = False,
) -> dict[str, Any]:
    """扫未打标 / 旧词表版本的 generated image|video 资产。spec §4.5。

    旧版本资产:带建议或低命中(≤2 标签)才重调 VLM;其余仅抬版本号(词表只增不删,
    旧标签仍合法,spec §4.5 成本控制)。

    force_vlm=True(词表大改后全量重打,如 2026-09-03 三轴扩到 ~95 词):谓词只看
    `auto_tag_taxonomy_version` 落后于当前词表(NULL 视为 0,未打标的一并算进去),
    命中的资产一律重调 VLM(不再按建议 / 命中数分流,也不走 embed_only / 仅抬版本号
    分支),caption 随之更新所以向量顺带重算;尺寸预检 / 无缩略图分支照旧。续跑
    (含退避续跑)透传 `force_vlm`,让整条自续跑链都是强制模式。dry_run + force_vlm
    仍零付费,`would_tag` 计全部落后版本资产。

    永久失败资产(极端小图尺寸预检 / VLM 明确素材错误 `AutoTagUpstreamRejected`)写空
    标签"结案"(计入 `rejected`),让它们不再匹配"未打标"谓词——否则会被下一轮
    backfill 无限重扫。模型下线 / 鉴权 / 权限 / 未知 4xx 以及 5xx / 网络 / 解析错误
    均保留原有字段(新资产保持 NULL)并计入 `failed`,交给后续 backfill 重试。

    M3 向量化(spec §5):`needs_vlm` 判定加 `caption is None`——caption 只有
    VLM 打标时才产出,M3 上线前的存量资产即便标签/关键词齐全也没有 caption,
    需要重调 VLM 补上(顺带拿到新 caption 用于组装检索文档)。`needs_vlm=False`
    但 `embedding IS NULL` 的资产(标签齐全、只是没算过向量,或曾经 embed 失败)
    走 `embed_only` 分支——不调 VLM,直接用已有 caption/keywords/auto_tags/prompt
    组文档算一次向量;两者都不成立(标签 + 向量都齐全,只是版本号落后)才走原有
    仅抬版本号分支。VLM 分支打标成功后也会顺带尝试算向量(计入同一个 `embedded`
    计数)——向量化失败不影响标签结果,不计入 `failed`,单独计 `embed_failed`,
    留 `embedding=NULL` 交下一轮 `embed_only` 重试(谓词已含 embedding IS NULL)。

    单次调用最多取 `BACKFILL_AUTO_TAGS_BATCH_LIMIT`(500)条,按需投喂进一条流式
    流水线:主协程逐行分类,非远程分支(尺寸预检 / 无缩略图 / dry_run / 仅抬版本)
    当场处理;需要远程调用的资产(取缩略图 → VLM → 向量)只带普通值进 task,同时
    在途最多 `settings.auto_tag_backfill_concurrency`(默认 24)条——每消费完一条
    再投喂一条,窗口始终打满;task 不碰 session / ORM,写库与计数全部回到主协程按
    完成顺序逐条做,每累计 `max(concurrency, 24)` 条 commit 一次并打进度。生产两轮
    实测定下这个形态:v2.0.0 串行 ~2.8s/条,500 条 23 分钟撞 arq job_timeout=900
    (worker 日志 2026-09-03T02:37:50 `900.04s ! backfill_auto_tags failed,
    TimeoutError`,job 失败无续跑、补扫停摆);v2.0.1 改成并发 24 的分块 gather,
    却被块内最慢一条拖住整块——worker 日志 2026-09-03T03:03 progress 时间戳每块
    24 条耗时 5.7–8.6s(网关并发下单次 VLM 延迟升到 5–8s),吞吐仅 ~3.5 条/秒,
    10.5 万存量要 8 小时,离 4 小时目标(≥7.4 条/秒)差一倍。另设
    `BACKFILL_AUTO_TAGS_TIME_BUDGET_SECONDS`(600s)job 内预算:消费循环每处理完
    一条检查,到点后不再投喂新 task,但等已在途的跑完并写库(不丢结果)再收尾
    (注册处另显式 timeout=1800 双保险)。
    远程调用(VLM / embeddings)在本 job 侧对 429 / 408 / 5xx / 网络错误带退避重试
    (`_call_with_backoff`,1/2/4s、Retry-After ≤30s 优先,最多 4 次),重试耗尽才落
    `failed`/`embed_failed`;明确素材错误及其它 4xx 不加这层退避重试。
    `auto_tag_asset` 单条 job 不经过这层,语义不变。

    处理完(或提前收尾)按同一谓词重新 COUNT 剩余量,非 dry_run 且仍有剩余时按三档决定
    续跑(`_job_id` 带时间戳,避免与固定 `_job_id="backfill_auto_tags"` 的手动/纳词
    触发互相挤占——见 scripts/enqueue_backfill.py 与 evolve_auto_tag_taxonomy):
    ① 本轮有实际进展(`tagged + version_bumped + rejected + embedded > 0`)→ 立即续跑,
    `stall_streak` 归零;② 零进展但 `failed + embed_failed > 0`(全是限流 / 5xx / 网络等
    瞬时失败)→ 带退避续跑:`_defer_by` = 60s × 2^stall_streak 封顶 900s,下一轮带
    `stall_streak + 1`,连续 `BACKFILL_MAX_STALL_STREAK`(6)轮零进展才真停,打 error
    日志 `backfill_auto_tag_stalled` 并发飞书 P2(worker error 日志只进 Loki,不会被
    error_alerts 自动抓);③ 零进展且没有瞬时失败(如全部 `skipped_no_thumb`)→ 不续跑,
    这类不是等一等就能好的。生产 v2.0.2 并发 48 撞网关 429 风暴,arq 结果键序列
    03:20:47 tagged/failed 496/4 → 03:24:59 331/169 → 03:26:11 142/358 → 03:27:20
    0/500,最后一轮零进展命中旧「无进展一律不续跑」保护,补扫静默停摆
    (`backfill_auto_tags:cont:1788405971` remaining 99946),人工降并发重新入队才恢复
    ——旧保护本意是防永久失败的一批资产无限自我入队,现在由 ③ 与 6 轮上限承担。
    续跑入队失败(Redis 抖动等)仅 warn,不影响本轮已完成的打标结果。

    dry_run=True:对已在词表内命中充分的旧版本资产仍只抬版本号计数(不实际写);
    对需要调 VLM 的资产**完全不调用**(VLM 是付费调用,dry_run 的语义是"核对
    规模",不是"预演真实调用")——只计入 `would_tag`,不写 storage / DB;`embed_only`
    资产同理只计入 `would_embed`,不调用 embeddings 网关(同样是付费调用);尺寸
    预检仍会跑并计入 `rejected`(零成本,帮运维预判有多少资产永远打不了标)。
    不续跑(否则会无限自我入队),但同样把 remaining 算出来供运维核对规模。
    """
    from app.services.auto_tag_service import is_dimension_too_small
    from app.services.auto_tag_taxonomy import load_taxonomy
    from app.settings import get_settings

    settings = get_settings()
    if not settings.auto_tag_active:
        return {"status": "disabled"}
    storage = ctx["storage"]
    session_factory = ctx["session_factory"]
    concurrency = settings.auto_tag_backfill_concurrency
    commit_every = max(concurrency, 24)
    started = time.monotonic()
    processed = tagged = version_bumped = skipped_no_thumb = rejected = 0
    would_tag = failed = would_embed = embedded = embed_failed = 0

    async with session_factory() as session:
        taxonomy = await load_taxonomy(session)
        if force_vlm:
            scan_clause = func.coalesce(Asset.auto_tag_taxonomy_version, 0) < taxonomy.version
        else:
            scan_clause = or_(
                Asset.auto_tags.is_(None),
                Asset.auto_tag_taxonomy_version < taxonomy.version,
                # embed_only 判据是 caption 是否存在,不是 auto_tags 命中数——
                # VLM 真跑过、四轴都没命中(auto_tags=[])却有 caption/keywords、
                # 只是 embedding 失败的正常资产,不该因为 cardinality(auto_tags)
                # ==0 被这条谓词永久排除在扫描之外(fix round 1 finding ①)。
                # 永久拒绝的"结案"资产(尺寸预检 / 素材错误)caption 恒为 NULL,天然
                # 不匹配这一支,不会被无限重扫。
                and_(
                    Asset.embedding.is_(None),
                    Asset.caption.is_not(None),
                ),
                # caption 因 VLM 输出畸形等原因为 NULL、但 auto_tags/keywords
                # 至少一列已有实际内容(说明标签/关键词那次跑成功了,只是 caption
                # 没写上)的资产要能重新进扫描重调 VLM 补 caption(fix round 1
                # finding ②)。结案资产 auto_tags/keywords 两列都是 [],
                # cardinality 均为 0,这一支天然把它们排除。
                and_(
                    Asset.caption.is_(None),
                    or_(
                        func.coalesce(func.cardinality(Asset.auto_tags), 0) > 0,
                        func.coalesce(func.cardinality(Asset.keywords), 0) > 0,
                    ),
                ),
            )
        predicate = (
            Asset.deleted_at.is_(None),
            Asset.source == "generated",
            Asset.kind.in_(("image", "video")),
            Generation.deleted_at.is_(None),
            Generation.kind.in_(("text_to_image", "text_to_video", "image_to_video")),
            # 画布作品不打标（K-8）；同一元组也算 remaining，两处一并排除。
            Generation.canvas_node_run_id.is_(None),
            scan_clause,
        )
        rows = (
            await session.execute(
                select(Asset, Generation.prompt)
                .join(Generation, Asset.generation_id == Generation.id)
                .where(*predicate)
                .limit(BACKFILL_AUTO_TAGS_BATCH_LIMIT)
            )
        ).all()
        in_flight: dict[asyncio.Task[_RemoteOutcome], Asset] = {}
        fed = 0
        since_commit = 0
        budget_reached = False

        def _log_progress() -> None:
            _jobs._log.info(
                "backfill_auto_tag_progress",
                processed=processed,
                tagged=tagged,
                version_bumped=version_bumped,
                rejected=rejected,
                embedded=embedded,
                embed_failed=embed_failed,
                failed=failed,
                dry_run=dry_run,
                force_vlm=force_vlm,
            )

        async def _settle() -> None:
            """一条资产处理完毕(远程或本地分支):每累计 commit_every 条 commit 一次并打进度。"""
            nonlocal since_commit
            since_commit += 1
            if since_commit < commit_every:
                return
            since_commit = 0
            if not dry_run:
                await session.commit()
            _log_progress()

        try:
            while True:
                # 按需投喂:窗口未满、还有行、预算未到才分类下一行。非远程分支在主协程
                # 当场处理;远程分支只带普通值进 task,不碰 session / ORM。
                while fed < len(rows) and not budget_reached and len(in_flight) < concurrency:
                    asset, prompt = rows[fed]
                    fed += 1
                    processed += 1
                    remote: Coroutine[Any, Any, _RemoteOutcome] | None = None
                    needs_vlm = (
                        force_vlm
                        or asset.auto_tags is None
                        or asset.keywords is None
                        or asset.caption is None
                        or bool(asset.auto_tag_suggested)
                        # 低命中(1-2 个标签)才值得重调 VLM 赌新词表能命中更多;真零命中
                        # (0 个)且 caption 已在 —— 上一轮 VLM 确实跑过且判定四轴都不
                        # 沾边,不该每轮都重新赌一次,交给 embed_only/抬版本号分支
                        # (fix round 1 finding ①:caption is None 的情形已被上面
                        # `asset.caption is None` 短路成 needs_vlm=True,这里只处理
                        # "caption 已写、tags 恰好是空列表"这一种组合)。
                        or 0 < len(asset.auto_tags) <= 2
                    )
                    if needs_vlm:
                        if is_dimension_too_small(asset.width, asset.height):
                            # 尺寸预检不依赖缩略图是否存在,永远优先判——mirror
                            # auto_tag_asset 的判断顺序(两处曾经不一致:这里先判
                            # no_thumbnail 再判 too_small,导致极端小图若恰好没有
                            # 缩略图会卡进 `skipped_no_thumb` 而不是直接"结案",
                            # 每轮 backfill 都白重扫一次、永远等不到缩略图补上)。
                            if not dry_run:
                                _close_case(asset, taxonomy.version)
                            rejected += 1
                            _jobs._log.info(
                                "auto_tag_skipped_too_small",
                                asset_id=str(asset.id),
                                width=asset.width,
                                height=asset.height,
                            )
                        elif not asset.thumbnail_storage_key:
                            skipped_no_thumb += 1
                        elif dry_run:
                            # dry_run 只核对规模,VLM 是付费调用,不实际打
                            would_tag += 1
                        else:
                            remote = _tag_remotely(
                                settings,
                                taxonomy,
                                storage,
                                asset_id=str(asset.id),
                                thumb_key=asset.thumbnail_storage_key,
                                prompt=prompt or "",
                            )
                    elif asset.embedding is None:
                        # 标签/关键词/caption 都齐全,只是没算过向量(M3 上线前存量,
                        # 或曾经 embed 失败)——不调 VLM,只用现有字段组文档算向量。
                        if dry_run:
                            would_embed += 1
                        else:
                            remote = _embed_remotely(
                                settings,
                                asset_id=str(asset.id),
                                caption=asset.caption,
                                keywords=list(asset.keywords or []),
                                tags=list(asset.auto_tags or []),
                                prompt=prompt or "",
                            )
                    else:
                        if not dry_run:
                            asset.auto_tag_taxonomy_version = taxonomy.version
                        version_bumped += 1
                    if remote is None:
                        await _settle()
                    else:
                        in_flight[asyncio.create_task(remote)] = asset

                if not in_flight:
                    break
                done, _ = await asyncio.wait(in_flight.keys(), return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    asset = in_flight.pop(task)
                    outcome = task.result()
                    if outcome.error is not None:
                        _jobs._log.warning(
                            "backfill_auto_tag_failed",
                            asset_id=str(asset.id),
                            error_type=type(outcome.error).__name__,
                            error=str(outcome.error)[:512],
                        )
                        failed += 1
                    elif outcome.rejected is not None:
                        _close_case(asset, taxonomy.version)
                        rejected += 1
                        _jobs._log.warning(
                            "auto_tag_rejected_by_model",
                            asset_id=str(asset.id),
                            status_code=outcome.rejected.status_code,
                            body=outcome.rejected.body[:512],
                        )
                    else:
                        if outcome.tag_result is not None:
                            result = outcome.tag_result
                            asset.auto_tags = result.tags
                            asset.auto_tag_taxonomy_version = taxonomy.version
                            asset.auto_tag_suggested = result.suggested or None
                            asset.keywords = result.keywords
                            asset.caption = result.caption
                            tagged += 1
                        # 向量化顺带算(spec §5):失败不算 failed(标签已成功),单独计
                        # embed_failed,留 embedding=NULL 交下一轮 embed_only 重试。
                        if outcome.embed_error is not None:
                            _jobs._log.warning(
                                "backfill_auto_tag_embed_failed",
                                asset_id=str(asset.id),
                                error_type=type(outcome.embed_error).__name__,
                                error=str(outcome.embed_error)[:512],
                            )
                            embed_failed += 1
                        else:
                            asset.embedding = outcome.embedding
                            embedded += 1
                    await _settle()
                    elapsed = time.monotonic() - started
                    if (
                        not budget_reached
                        and fed < len(rows)
                        and elapsed >= BACKFILL_AUTO_TAGS_TIME_BUDGET_SECONDS
                    ):
                        budget_reached = True
                        _jobs._log.info(
                            "backfill_auto_tag_time_budget_reached",
                            processed=processed,
                            deferred=len(rows) - fed,
                            elapsed_seconds=round(elapsed, 1),
                        )
        finally:
            for task in in_flight:
                task.cancel()

        if since_commit:
            if not dry_run:
                await session.commit()
            _log_progress()

        # committed 后重新按同谓词 COUNT:非 dry_run 时已处理的资产不再匹配
        # (auto_tags/version 已更新),差值就是真正还剩多少；dry_run 未写任何
        # 变化,COUNT 原样反映规模,仅供运维核对不触发续跑。
        remaining = (
            await session.execute(
                select(func.count())
                .select_from(Asset)
                .join(Generation, Asset.generation_id == Generation.id)
                .where(*predicate)
            )
        ).scalar() or 0

    summary = {
        "processed": processed,
        "tagged": tagged,
        "version_bumped": version_bumped,
        "skipped_no_thumb": skipped_no_thumb,
        "rejected": rejected,
        "would_tag": would_tag,
        "would_embed": would_embed,
        "embedded": embedded,
        "embed_failed": embed_failed,
        "failed": failed,
        "remaining": remaining,
    }
    made_progress = (tagged + version_bumped + rejected + embedded) > 0
    stalled = not made_progress and (failed + embed_failed) > 0
    next_stall_streak = stall_streak + 1 if stalled else 0
    continued = (
        remaining > 0
        and not dry_run
        and (made_progress or (stalled and next_stall_streak < BACKFILL_MAX_STALL_STREAK))
    )
    _jobs._log.info(
        "backfill_auto_tag_done",
        dry_run=dry_run,
        force_vlm=force_vlm,
        continued=continued,
        stall_streak=stall_streak,
        **summary,
    )

    if continued:
        arq_pool = ctx.get("arq_pool")
        if arq_pool is None:
            _jobs._log.warning(
                "backfill_auto_tag_continuation_skipped_no_pool", remaining=remaining
            )
        else:
            enqueue_kwargs: dict[str, Any] = {
                "_job_id": f"backfill_auto_tags:cont:{int(time.time())}"
            }
            if force_vlm:
                enqueue_kwargs["force_vlm"] = True
            if stalled:
                defer_seconds = _stall_defer_seconds(stall_streak)
                enqueue_kwargs["stall_streak"] = next_stall_streak
                enqueue_kwargs["_defer_by"] = timedelta(seconds=defer_seconds)
                _jobs._log.warning(
                    "backfill_auto_tag_continuation_deferred",
                    remaining=remaining,
                    failed=failed,
                    embed_failed=embed_failed,
                    stall_streak=next_stall_streak,
                    defer_seconds=defer_seconds,
                )
            try:
                await arq_pool.enqueue_job("backfill_auto_tags", False, **enqueue_kwargs)
            except Exception as exc:
                _jobs._log.warning(
                    "backfill_auto_tag_continuation_enqueue_failed",
                    error_type=type(exc).__name__,
                    error=str(exc)[:512],
                )
    elif remaining > 0 and not dry_run:
        if stalled:
            _jobs._log.error(
                "backfill_auto_tag_stalled",
                remaining=remaining,
                failed=failed,
                embed_failed=embed_failed,
                stall_streak=next_stall_streak,
            )
            await send_feishu_alert(
                level="P2",
                title="智能标签补扫停摆",
                body=(
                    f"连续 {next_stall_streak} 轮零进展(全部为限流 / 上游 / 网络等瞬时失败),"
                    "已停止自动续跑。\n"
                    f"剩余 {remaining} 条待处理;本轮 failed {failed} / embed_failed "
                    f"{embed_failed}。\n"
                    "请确认网关限流或上游状态恢复后手动重新入队:make backfill-auto-tags"
                ),
                settings=settings,
            )
        else:
            _jobs._log.warning(
                "backfill_auto_tag_continuation_skipped_no_progress", remaining=remaining
            )

    return summary
