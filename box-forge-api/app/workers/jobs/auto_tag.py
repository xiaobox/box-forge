"""智能标签 arq job:persist 后 best-effort 打标,失败不阻塞主链路。spec §4.4。

`evolve_auto_tag_taxonomy` 是本文件第二个 job(spec §4.8):周度 cron 聚合高频
新词建议 → LLM 裁决官给 admit/reject → 代码层硬校验(不信任 LLM 输出,只能挑
候选集里的词不能造)→ 落库(词表 + 裁决台账)→ enqueue 定向重扫 → 飞书留痕。
"""

from __future__ import annotations

import uuid
from typing import Any

import httpx
from sqlalchemy import func, select

from app.models import Asset, AutoTagWord, AutoTagWordDecision, Generation
from app.observability.feishu_alerter import send_feishu_alert
from app.services.auto_tag_service import (
    AutoTagParseError,
    AutoTagUpstreamRejected,
    SuggestionCandidate,
    aggregate_suggestions,
    big_bucket_words,
    build_adjudicator_messages,
    chat_completion,
    is_dimension_too_small,
    load_tag_coverage,
    parse_adjudicator_decisions,
    tag_asset_content,
)
from app.services.auto_tag_taxonomy import (
    MAX_TOTAL_WORDS,
    load_taxonomy,
    word_format_valid,
)
from app.services.embed_service import build_document, embed_texts
from app.settings import get_settings
from app.workers import jobs as _jobs
from app.workers.enqueue_backfill_auto_tags import enqueue_backfill_auto_tags

_TAGGABLE_GEN_KINDS = ("text_to_image", "text_to_video", "image_to_video")
MIN_SUGGEST_COUNT = 30
# 思考型模型 thinking 计入 max_tokens:带覆盖率的提示词下 50 个候选实测 8000 仍被截断
# (正文多行 JSON ~5300 chars + thinking),给到 16000;超时同步放宽。
ADJUDICATOR_MAX_TOKENS = 16000
ADJUDICATOR_TIMEOUT_SECONDS = 300.0


async def auto_tag_asset(ctx: dict[str, Any], asset_id: str) -> dict[str, Any]:
    settings = get_settings()
    if not settings.auto_tag_active:
        return {"status": "disabled"}
    session_factory = ctx["session_factory"]
    storage = ctx["storage"]
    async with session_factory() as session:
        row = (
            await session.execute(
                select(Asset, Generation)
                .join(Generation, Asset.generation_id == Generation.id)
                .where(Asset.id == uuid.UUID(asset_id))
            )
        ).first()
        if row is None:
            return {"status": "skip", "reason": "missing"}
        asset, gen = row
        if (
            asset.deleted_at is not None
            or asset.source != "generated"
            or asset.kind not in ("image", "video")
            or gen.kind not in _TAGGABLE_GEN_KINDS
            or gen.canvas_node_run_id is not None
        ):
            return {"status": "skip", "reason": "not_taggable"}
        taxonomy = await load_taxonomy(session)
        if (
            asset.auto_tags is not None
            and asset.keywords is not None
            and asset.auto_tag_taxonomy_version == taxonomy.version
        ):
            return {"status": "skip", "reason": "already_tagged"}
        if is_dimension_too_small(asset.width, asset.height):
            # 对过小的图片跳过模型调用并写入空标签。
            asset.auto_tags = []
            asset.auto_tag_taxonomy_version = taxonomy.version
            asset.auto_tag_suggested = None
            asset.keywords = []
            await session.commit()
            _jobs._log.info(
                "auto_tag_skipped_too_small",
                asset_id=asset_id,
                width=asset.width,
                height=asset.height,
            )
            return {"status": "rejected", "reason": "too_small"}
        if not asset.thumbnail_storage_key:
            _jobs._log.warning("auto_tag_no_thumbnail", asset_id=asset_id)
            return {"status": "skip", "reason": "no_thumbnail"}
        try:
            thumb = await storage.get_object_bytes(asset.thumbnail_storage_key)
            result = await tag_asset_content(
                settings, taxonomy, prompt=gen.prompt or "", thumb_bytes=thumb
            )
        except AutoTagUpstreamRejected as exc:
            # 仅明确的素材错误写空标签"结案";模型/权限等故障走 failed,保留原字段。
            asset.auto_tags = []
            asset.auto_tag_taxonomy_version = taxonomy.version
            asset.auto_tag_suggested = None
            asset.keywords = []
            await session.commit()
            _jobs._log.warning(
                "auto_tag_rejected_by_model",
                asset_id=asset_id,
                status_code=exc.status_code,
                body=exc.body[:512],
            )
            return {
                "status": "rejected",
                "reason": "upstream_rejected",
                "status_code": exc.status_code,
            }
        except Exception as exc:
            _jobs._log.warning(
                "auto_tag_failed",
                asset_id=asset_id,
                error_type=type(exc).__name__,
                error=str(exc)[:512],
            )
            return {"status": "failed"}
        asset.auto_tags = result.tags
        asset.auto_tag_taxonomy_version = taxonomy.version
        asset.auto_tag_suggested = result.suggested or None
        asset.keywords = result.keywords
        asset.caption = result.caption
        await session.commit()
        _jobs._log.info(
            "auto_tag_succeeded",
            asset_id=asset_id,
            tags=result.tags,
            suggested_count=len(result.suggested),
        )
        # 向量化独立成第二次 commit(spec §5):即使 embeddings 网关调用失败,
        # 已落库的 tags/keywords/caption 也不回滚——留 embedding=NULL 交下次
        # backfill(needs_vlm=False 但 embedding IS NULL → embed_only)补算,
        # 不必重烧一次 VLM。
        try:
            document = build_document(
                result.caption, result.keywords, result.tags, gen.prompt or ""
            )
            asset.embedding = (await embed_texts(settings, [document]))[0]
            await session.commit()
        except Exception as exc:
            _jobs._log.warning(
                "auto_tag_embed_failed",
                asset_id=asset_id,
                error_type=type(exc).__name__,
                error=str(exc)[:512],
            )
        return {"status": "tagged", "tags": result.tags}


async def evolve_auto_tag_taxonomy(ctx: dict[str, Any]) -> dict[str, Any]:
    """周度自动纳词:聚合候选 → LLM 裁决 → 硬校验 → 落库 → 定向重扫 → 飞书留痕。

    spec §4.8。裁决官除词表外还拿到每个现有词的覆盖率 share(load_tag_coverage),
    按「拆大桶、纳子类」裁决——生产 2026-09-03 首轮 50 个候选全被旧准则以近义驳回,
    而 3D卡通/玩具渲染 覆盖 51%、明亮 45%,词表无区分度(BIG_BUCKET_SHARE 注释)。
    LLM 调用/解析异常 → warn + 返回 failed,下周 cron 自然重试
    (不重试本轮,不落任何裁决——保持"候选未处理"状态等下轮再聚合)。同一词面
    跨轴产生多个候选时只有首个裁决生效,详见下方 processed_words 注释。

    admit 被「每轮纳词上限」/「词表容量上限」挡下的词只算 deferred:不写台账,
    aggregate_suggestions 永久跳过所有已裁决词,若写成 reject 它就再也回不到候选
    池——候选积压时连跑几轮也吸收不了。LLM 自判 reject 与词格式不合法是终局判断,
    照旧写 reject 记录。
    """
    settings = get_settings()
    if not settings.auto_tag_active:
        return {"status": "disabled"}

    session_factory = ctx["session_factory"]
    async with session_factory() as session:
        candidates = await aggregate_suggestions(session, min_count=MIN_SUGGEST_COUNT)
        if not candidates:
            _jobs._log.info(
                "auto_tag_evolve_done", admitted=0, rejected=0, deferred=0, candidates=0
            )
            return {
                "status": "no_candidates",
                "admitted": 0,
                "rejected": 0,
                "deferred": 0,
                "candidates": 0,
            }

        taxonomy = await load_taxonomy(session)
        coverage = await load_tag_coverage(session)
        messages = build_adjudicator_messages(taxonomy, candidates, coverage=coverage)
        try:
            content = await chat_completion(
                settings,
                model=settings.auto_tag_adjudicator_model,
                messages=messages,
                # 思考型模型的 thinking 也计入 max_tokens：生产实测 50 个候选要
                # 3705(思考)+2126(正文) tokens，2000 会把正文截成一句乱码；超时同理。
                max_tokens=ADJUDICATOR_MAX_TOKENS,
                request_timeout_seconds=ADJUDICATOR_TIMEOUT_SECONDS,
            )
            decisions = parse_adjudicator_decisions(content)
        except (httpx.HTTPError, AutoTagParseError) as exc:
            _jobs._log.warning(
                "auto_tag_evolve_failed",
                error_type=type(exc).__name__,
                error=str(exc)[:512],
            )
            return {"status": "failed"}

        candidate_map: dict[tuple[str, str], SuggestionCandidate] = {
            (c.word, c.axis): c for c in candidates
        }
        current_total = (
            await session.execute(select(func.count()).select_from(AutoTagWord))
        ).scalar() or 0
        next_version = taxonomy.version + 1
        max_admit = settings.auto_tag_max_admit_per_round

        admitted_words: list[str] = []
        rejected_count = 0
        deferred_count = 0
        # 同词面跨轴碰撞防护:AutoTagWord/AutoTagWordDecision 都是 word 单列主键,
        # 但 aggregate_suggestions 按"轴:词"聚合,同一词面可在两个轴各自成候选
        # (如 用途:狐狸 + 风格:狐狸)。LLM 若对两者都给出裁决,第二次写同 PK 会在
        # commit 时撞 IntegrityError,逃出 job、整轮回滚。这里记录本轮已处理过的
        # 词面,首个裁决生效,后续同词裁决一律跳过(不写词表也不写台账——台账同样
        # 是 word 单 PK)。被跳过的候选下轮聚合时该词已落表/已有裁决,会被自然
        # 排除,不会无限循环。
        processed_words: dict[str, str] = {}

        for dec in decisions:
            candidate = candidate_map.get((dec.word, dec.axis))
            if candidate is None:
                # 只能挑不能造(spec §4.8 #3):候选集之外的词一律丢弃,幻觉词/
                # 注入词在这一闸拦截,不写任何台账(它本来就不是本轮真实候选)。
                _jobs._log.warning(
                    "auto_tag_evolve_unknown_word_dropped",
                    word=dec.word,
                    axis=dec.axis,
                )
                continue

            first_axis = processed_words.get(candidate.word)
            if first_axis is not None:
                _jobs._log.info(
                    "auto_tag_evolve_word_axis_conflict",
                    word=candidate.word,
                    first_axis=first_axis,
                    axis=candidate.axis,
                )
                continue
            processed_words[candidate.word] = candidate.axis

            final_decision = dec.decision
            final_rationale = dec.rationale

            if final_decision == "admit" and not word_format_valid(candidate.word):
                final_decision = "reject"
                final_rationale = "词格式不合法"

            if final_decision == "admit":
                deferred_reason = None
                if len(admitted_words) >= max_admit:
                    deferred_reason = "每轮纳词上限"
                elif current_total + len(admitted_words) >= MAX_TOTAL_WORDS:
                    deferred_reason = "词表容量上限"
                if deferred_reason is not None:
                    deferred_count += 1
                    _jobs._log.info(
                        "auto_tag_evolve_deferred_by_cap",
                        word=candidate.word,
                        axis=candidate.axis,
                        reason=deferred_reason,
                    )
                    continue

            if final_decision == "admit":
                session.add(
                    AutoTagWord(
                        word=candidate.word,
                        axis=candidate.axis,
                        version_added=next_version,
                        source="auto",
                        suggest_count=candidate.count,
                        rationale=final_rationale,
                    )
                )
                admitted_words.append(candidate.word)
            else:
                rejected_count += 1

            session.add(
                AutoTagWordDecision(
                    word=candidate.word,
                    axis=candidate.axis,
                    decision=final_decision,
                    rationale=final_rationale,
                )
            )

        await session.commit()

    arq_pool = ctx.get("arq_pool")
    if arq_pool is not None:
        # 走共享 helper(mirror scripts/enqueue_backfill.py --auto-tags 分支)
        # 而非裸 enqueue_job:固定 _job_id 防手动/纳词触发的重扫叠加入队,但
        # arq 0.28 只要上一只的结果键还在(complete 后 keep_result 默认
        # 3600s)就会误判"已在跑"返回 None——helper 先探真实状态,只有真正
        # 在跑(queued/deferred/in_progress)才跳过。enqueue 失败(Redis 抖动)
        # 或确认已在跑都只 info/warn,不让纳词本身的落库结果 / 飞书留痕受影响
        # (下次手动或下轮纳词仍会补上重扫)。
        try:
            status, _job = await enqueue_backfill_auto_tags(arq_pool, dry_run=False)
        except Exception as exc:
            _jobs._log.warning(
                "auto_tag_rescan_enqueue_failed",
                error_type=type(exc).__name__,
                error=str(exc)[:512],
            )
        else:
            if status == "already_running":
                _jobs._log.info("auto_tag_rescan_skipped_running")

    admitted_summary = "、".join(admitted_words) if admitted_words else "无"
    deferred_note = f"，{deferred_count} 个词因每轮上限留到下轮" if deferred_count else ""
    await send_feishu_alert(
        level="P3",
        title="智能标签词表自动纳词",
        body=f"纳词: {admitted_summary}（驳回 {rejected_count} 个{deferred_note}）",
        settings=settings,
    )

    _jobs._log.info(
        "auto_tag_evolve_done",
        admitted=len(admitted_words),
        rejected=rejected_count,
        deferred=deferred_count,
        candidates=len(candidates),
        big_buckets=big_bucket_words(coverage),
    )
    return {
        "status": "evolved",
        "admitted": len(admitted_words),
        "rejected": rejected_count,
        "deferred": deferred_count,
        "candidates": len(candidates),
    }
