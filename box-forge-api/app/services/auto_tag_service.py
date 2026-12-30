"""智能标签打标服务:VLM 消息构造 / 输出解析白名单校验 / 网关 chat 调用。spec §4.3。"""

from __future__ import annotations

import base64
import json
import logging
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, cast

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.auto_tag_taxonomy import AXES, MAX_WORD_LEN, TaxonomyView
from app.settings import Settings

PROMPT_SNIPPET_MAX = 500
SUGGEST_PER_AXIS_MAX = 3
TAGS_PER_AXIS_MAX = 2
# M2 内容关键词(spec 2026-09-02 §3):VLM 自由名词含上位词链,走搜索框,不进受控
# 词表——因此清洗规则与「新词建议」不同:不比对白名单,只做长度/字符/去重/上限。
KEYWORD_MAX_LEN = 8
KEYWORDS_MAX = 12
# M3 内容描述(spec 2026-09-02 §3):一句中文画面描述,喂给 embed_service 拼装
# 检索文档的语义主干(关键词/标签是名词枚举,描述补上关系与场景,提升混合检索召回)。
CAPTION_MAX_LEN = 60
_KW_BAD = set(",，:：;；。.!?！？/\\|()（）[]【】\"'`、「」『』《》〈〉“”‘’")
# 防 cron 永久卡死:候选词长期堆积(如一次性接入大批历史素材)可能远超一次 LLM
# 裁决官调用能合理消化的量;每轮只送前 N 个(count 降序,aggregate_suggestions
# 已排好序),其余留到下一轮 —— 本轮被裁决(admit/reject)的词会落入台账,
# 下轮自然让位给次高频候选,不会无限卡在同一批。
MAX_ADJUDICATION_CANDIDATES = 50
# 「大桶」阈值:现有词打在 ≥15% 已打标作品上即视为几乎每张都中、筛选无区分度。
# 优先收录高覆盖率标签下有区分度的子类。
BIG_BUCKET_SHARE = 0.15
_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.MULTILINE)
# 修复新词建议字段中的集合写法，优先转换为数组，失败则去掉整个字段。
_SUGGESTION_SET_RE = re.compile(r'"新词建议"\s*:\s*\{([^{}]*)\}')
# 补回被项目符号替换的键名左引号。
_UNQUOTED_KEY_RE = re.compile(r'(?m)^(\s*)[•·*\-]?\s*([^\s"{}\[\],:]+)"\s*:')
# 字段级兜底:整段 JSON 修不好时,按已知字段名各自抓一次(数组抓到 ] 为止,描述抓到行尾引号)。
_FIELD_ARRAY_RE = re.compile(r'"?(?P<key>用途|风格|色调|关键词)"?\s*:\s*\[(?P<body>[^\]]*)\]')
_FIELD_CAPTION_RE = re.compile(r'"?描述"?\s*:\s*"(?P<body>[^"\n]*)"')
_SUGGESTION_BLOCK_RE = re.compile(
    r',\s*"新词建议"\s*:\s*\{[^{}]*\}|"新词建议"\s*:\s*\{[^{}]*\}\s*,?'
)

logger = logging.getLogger(__name__)


class AutoTagParseError(ValueError):
    pass


# 「稍后再试」语义的 4xx(RFC 9110 §15.5.9 408 Request Timeout / RFC 6585 §4 429 Too
# Many Requests):请求本身合法,只是这一刻不该发——存量补扫分块并发后触发网关限流
# 更常见,若按永久拒绝结案会把资产错误写空标签。走瞬时通道留 NULL 下轮重试。
TRANSIENT_HTTP_4XX = frozenset({408, 429})


class AutoTagUpstreamRejected(Exception):  # noqa: N818
    """VLM 网关明确拒绝素材输入,永久失败、重试无意义。

    例如 1×1px 图片会触发 HTTP 400，错误码为
    `invalid_parameter_error`「must be larger than 10」。只匹配这类已确认
    的素材错误;模型下线、鉴权、权限或未知 4xx 不证明素材本身不合法。
    与上游/网络故障不同,这类素材换个时间重试结果不会变,
    调用方(auto_tag_asset / backfill_auto_tags)据此把资产标记为已处理
    (写空标签)而不是留 NULL 等下次重扫——否则会对必然失败的资产无限重试。
    """

    def __init__(self, status_code: int, body: str) -> None:
        self.status_code = status_code
        self.body = body
        super().__init__(f"upstream rejected ({status_code}): {body}")


def _is_permanent_image_rejection(response: httpx.Response) -> bool:
    if response.status_code != 400:
        return False
    body = response.text.lower()
    return (
        "invalid_parameter_error" in body
        and "must be larger than 10" in body
        and re.search(r"\b(width|height|image)\b", body) is not None
    )


# 在请求模型前排除过小的图片。
AUTO_TAG_MIN_DIMENSION_PX = 10


def is_dimension_too_small(width: int | None, height: int | None) -> bool:
    if width is None or height is None:
        return False
    return min(width, height) <= AUTO_TAG_MIN_DIMENSION_PX


@dataclass(frozen=True)
class AutoTagResult:
    tags: list[str]
    suggested: list[str]  # "轴:词"
    keywords: list[str] = field(default_factory=list)
    caption: str | None = None


@dataclass(frozen=True)
class SuggestionCandidate:
    word: str
    axis: str
    count: int


@dataclass(frozen=True)
class AdjudicationDecision:
    word: str
    axis: str
    decision: str  # admit | reject
    rationale: str


def build_tagging_messages(
    prompt: str, thumb_b64: str, taxonomy: TaxonomyView
) -> list[dict[str, Any]]:
    vocab = json.dumps(taxonomy.axes, ensure_ascii=False)
    format_hint = json.dumps(
        {**{a: [] for a in AXES}, "关键词": [], "描述": "", "新词建议": {}}, ensure_ascii=False
    )
    system = (
        "你是游戏美术素材标签员。根据图片内容(prompt 仅作辅助参考),"
        "从下面受控词表中选出最贴切的标签。每个维度选 0-2 个,只能用词表中出现的词,"
        "一个都不符合的维度返回空数组。"
        "若画面有词表完全没覆盖的重要概念,写进 `新词建议`。`新词建议` 必须是对象:"
        f"键只能是 {'/'.join(AXES)} 三轴之一,值是字符串数组,"
        '如 {"风格":["赛博朋克"]};每轴 0-3 个短词(≤12 字);没有就写 {}。'
        "另外输出 `关键词`:对画面主要内容给出从粗到细的名词链(如 动物、狗、柯基),"
        "每一级都单独列出;再补道具/场景/动作/材质类名词;共 3-10 个,每个 ≤8 字,"
        "只要名词,不要形容词,不要重复风格/色调词表里的词。"
        "另输出 `描述`:一句 ≤40 字的中文画面描述,只说画面,不带评价。"
        "只输出 JSON,格式 "
        f"{format_hint}。"
        f"\n词表: {vocab}"
    )
    snippet = (prompt or "").strip()[:PROMPT_SNIPPET_MAX]
    return [
        {"role": "system", "content": system},
        {
            "role": "user",
            "content": [
                {"type": "text", "text": f"prompt: {snippet}"},
                {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{thumb_b64}"}},
            ],
        },
    ]


def _clean_keywords(raw: Any) -> list[str]:
    """关键词清洗:与「新词建议」不同,不比对受控词表白名单——只做长度/字符/去重/上限。

    逐词剥空白、丢非法字符(标点/括号/引号,同「新词建议」的逗号红线:discover
    feed `tag=a,b` 按逗号拆分,含逗号的词落库后会被误拆)+ 含内部空白的词一律
    丢(如 "a b" 不是单个名词)、英文统一小写(去重前,防「Dog」/「dog」被当两个不同
    关键词)、跨词去重保序、截断至 KEYWORDS_MAX。
    """
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for w in raw:
        if not isinstance(w, str):
            continue
        w2 = w.strip()
        if (
            not (1 <= len(w2) <= KEYWORD_MAX_LEN)
            or any(c.isspace() for c in w2)
            or any(c in _KW_BAD for c in w2)
        ):
            continue
        w2 = w2.lower()
        if w2 in seen:
            continue
        seen.add(w2)
        out.append(w2)
        if len(out) >= KEYWORDS_MAX:
            break
    return out


def _clean_caption(raw: Any) -> str | None:
    """画面描述清洗:非字符串/空字符串一律 None;换行/连续空白折叠成单空格;截断至

    CAPTION_MAX_LEN(VLM 偶尔不遵守"≤40 字"的软约束,截断是硬边界,供
    embed_service.build_document 与前端展示共用同一份已清洗值)。
    """
    if not isinstance(raw, str):
        return None
    cleaned = re.sub(r"\s+", " ", raw).strip()
    if not cleaned:
        return None
    return cleaned[:CAPTION_MAX_LEN]


def _loads_dict(raw: str) -> dict[str, Any]:
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("not a dict")
    return cast(dict[str, Any], data)


def _repair_suggestion_set_literal(raw: str) -> str | None:
    """集合写法 → 数组:{"a", "b"} 变 ["a", "b"]。括号里含 `:` 说明已是对象,不动。

    修好后 新词建议 是 list 而非 dict,parse_and_validate 的 dict 分支自然跳过 ——
    集合写法没有轴归属,纳词 cron 需要轴,不猜轴、直接丢弃建议。
    """
    m = _SUGGESTION_SET_RE.search(raw)
    if m is None or ":" in m.group(1) or not m.group(1).strip():
        return None
    return f'{raw[: m.start()]}"新词建议": [{m.group(1)}]{raw[m.end() :]}'


def _strip_suggestion_block(raw: str) -> str | None:
    """整块剥离 新词建议,保住 用途/风格/色调/关键词/描述。

    交替式先吃「前置逗号 + 块」(块在中间或末尾),再吃「块 + 后置逗号」(块在
    开头),保证剥完剩余 JSON 不留悬空逗号。
    """
    stripped, n = _SUGGESTION_BLOCK_RE.subn("", raw, count=1)
    return stripped if n else None


def _repair_unquoted_keys(raw: str) -> str | None:
    """行首键名补回左引号(顺带吃掉顶替它的项目符号)。没命中返回 None。"""
    repaired, n = _UNQUOTED_KEY_RE.subn(r'\1"\2":', raw)
    return repaired if n else None


def _extract_known_fields(raw: str) -> str | None:
    """字段级兜底:逐个字段用正则从原文抓出来重新拼一份合法 JSON。

    只认 用途/风格/色调/关键词/描述 五个已知字段,新词建议 直接丢(拿不到轴归属);
    一个轴字段都抓不到就放弃(返回 None),避免把一段乱码当成「全空结果」写库。
    """
    fields: dict[str, Any] = {}
    for m in _FIELD_ARRAY_RE.finditer(raw):
        try:
            fields[m.group("key")] = json.loads(f"[{m.group('body')}]")
        except ValueError:
            continue
    cap = _FIELD_CAPTION_RE.search(raw)
    if cap:
        fields["描述"] = cap.group("body")
    if not any(axis in fields for axis in AXES):
        return None
    return json.dumps(fields, ensure_ascii=False)


def _load_vlm_object(raw: str) -> dict[str, Any]:
    try:
        return _loads_dict(raw)
    except ValueError as exc:
        original = exc
    repairs = (
        (1, _repair_suggestion_set_literal),
        (2, _strip_suggestion_block),
        (3, _repair_unquoted_keys),
        (4, _extract_known_fields),
    )
    for level, repair in repairs:
        repaired = repair(raw)
        if repaired is None:
            continue
        try:
            data = _loads_dict(repaired)
        except ValueError:
            continue
        logger.info("auto_tag_json_repaired: level=%d", level)
        return data
    raise AutoTagParseError(f"unparseable VLM output: {original}") from original


def parse_and_validate(content: str, taxonomy: TaxonomyView) -> AutoTagResult:
    raw = _FENCE_RE.sub("", content.strip()).strip()
    data = _load_vlm_object(raw)
    tags: list[str] = []
    for axis in AXES:
        vals = data.get(axis)
        if not isinstance(vals, list):
            continue
        # VLM 偶发重复词面(同轴内)会让 count 双计 / lightbox 渲染重复 key,
        # 同轴去重(保序)后再按每轴 ≤2 截断(spec §4.3 "每个维度选 0-2 个")。
        axis_seen: set[str] = set()
        axis_tags: list[str] = []
        for w in vals:
            if not (isinstance(w, str) and w in taxonomy.all_words):
                continue
            if w in axis_seen:
                continue
            axis_seen.add(w)
            axis_tags.append(w)
        tags.extend(axis_tags[:TAGS_PER_AXIS_MAX])
    suggested: list[str] = []
    sug = data.get("新词建议")
    if isinstance(sug, dict):
        for axis, vals in sug.items():
            if axis not in AXES or not isinstance(vals, list):
                continue
            kept: list[str] = []
            seen: set[str] = set()
            for w in vals:
                if not isinstance(w, str):
                    continue
                w2 = w.strip()
                if not (0 < len(w2) <= MAX_WORD_LEN):
                    continue
                if ":" in w2 or "：" in w2 or "," in w2 or "，" in w2:
                    continue
                if w2 in taxonomy.all_words or w2 in seen:
                    continue
                seen.add(w2)
                kept.append(w2)
            suggested.extend(f"{axis}:{w}" for w in kept[:SUGGEST_PER_AXIS_MAX])
    keywords = _clean_keywords(data.get("关键词"))
    caption = _clean_caption(data.get("描述"))
    return AutoTagResult(tags=tags, suggested=suggested, keywords=keywords, caption=caption)


async def chat_completion(
    settings: Settings,
    *,
    model: str,
    messages: list[dict[str, Any]],
    max_tokens: int = 400,
    request_timeout_seconds: float = 30.0,
    enable_thinking: bool | None = None,
) -> str:
    # 空串要变成 None：httpx 会把 proxy="" 当作一个真实代理地址去解析（同
    # app/providers/factory.py / ucloud_gateway.py 的 "" → None 处理）。
    # 批量审核候选词比单次打标更慢，调用方可以配置较长的超时。
    body: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": 0,
    }
    if enable_thinking is not None and settings.discovery_provider == "ucloud":
        body["enable_thinking"] = enable_thinking
    async with httpx.AsyncClient(
        timeout=request_timeout_seconds, proxy=settings.discovery_proxy
    ) as client:
        resp = await client.post(
            f"{settings.discovery_base_url}/chat/completions",
            headers=settings.discovery_headers,
            json=body,
        )
        if _is_permanent_image_rejection(resp):
            raise AutoTagUpstreamRejected(resp.status_code, resp.text[:300])
        resp.raise_for_status()
        return cast(str, resp.json()["choices"][0]["message"]["content"])


async def tag_asset_content(
    settings: Settings, taxonomy: TaxonomyView, *, prompt: str, thumb_bytes: bytes
) -> AutoTagResult:
    b64 = base64.b64encode(thumb_bytes).decode()
    messages = build_tagging_messages(prompt, b64, taxonomy)
    last_exc: Exception | None = None
    for _attempt in (1, 2):  # spec §4.4:至多两次尝试,再失败留 NULL 交 backfill 兜底
        try:
            content = await chat_completion(
                settings,
                model=settings.auto_tag_model,
                messages=messages,
                enable_thinking=False if settings.auto_tag_model == "qwen3.5-plus" else None,
            )
            return parse_and_validate(content, taxonomy)
        # AutoTagUpstreamRejected(明确的素材错误)刻意不在此列——永久失败重试无意义,
        # 直接向上抛给调用方(auto_tag_asset / backfill_auto_tags)按"已处理,
        # 写空标签"分支收口,而不是当瞬时错误重试两次再留 NULL。
        except (httpx.HTTPError, AutoTagParseError) as exc:
            last_exc = exc
    raise last_exc  # type: ignore[misc]


async def aggregate_suggestions(
    session: AsyncSession, *, min_count: int
) -> list[SuggestionCandidate]:
    """聚合 `assets.auto_tag_suggested` 高频候选词。spec §4.8 #1。

    排除:出现次数 < min_count 的、已在词表(vocab)的、已有裁决记录(decided,
    无论 admit 还是 reject)的——已裁决词不重复送审。

    返回按 count 降序,并截断至 `MAX_ADJUDICATION_CANDIDATES`(防单轮候选量
    暴增拖垮 LLM 裁决调用;其余留到下一轮,本轮被裁决的词落台账后自然让位)。
    """
    from sqlalchemy import func, select

    from app.models import Asset, AutoTagWord, AutoTagWordDecision

    col = func.unnest(Asset.auto_tag_suggested).label("s")
    sub = (
        select(col)
        .where(Asset.deleted_at.is_(None), Asset.auto_tag_suggested.isnot(None))
        .subquery()
    )
    rows = (
        await session.execute(
            select(sub.c.s, func.count())
            .group_by(sub.c.s)
            .having(func.count() >= min_count)
            .order_by(func.count().desc())
        )
    ).all()
    vocab = {w for (w,) in (await session.execute(select(AutoTagWord.word))).all()}
    decided = {w for (w,) in (await session.execute(select(AutoTagWordDecision.word))).all()}
    out: list[SuggestionCandidate] = []
    for s, count in rows:
        if ":" not in s:
            continue
        axis, word = s.split(":", 1)
        if axis in AXES and word not in vocab and word not in decided:
            out.append(SuggestionCandidate(word=word, axis=axis, count=count))
    return out[:MAX_ADJUDICATION_CANDIDATES]


async def low_hit_stats(session: AsyncSession) -> dict[str, int]:
    """已打标可见资产的覆盖率体检:spec §4.8 附加运维指标。

    范围:`auto_tags IS NOT NULL`(已打标,区别于 NULL=未打标)且未软删、
    `source='generated'`、`kind IN ('image','video')`。
    tagged_total = 范围内总数;low_hit = 范围内 `auto_tags` 为空数组或命中
    <=2 个标签的数量——词表覆盖不足的信号,不含未打标资产。
    """
    from sqlalchemy import and_, func, select

    from app.models import Asset

    visible_tagged = and_(
        Asset.auto_tags.isnot(None),
        Asset.deleted_at.is_(None),
        Asset.source == "generated",
        Asset.kind.in_(("image", "video")),
    )
    tagged_total = (
        await session.execute(select(func.count()).select_from(Asset).where(visible_tagged))
    ).scalar_one()
    low_hit = (
        await session.execute(
            select(func.count())
            .select_from(Asset)
            .where(
                visible_tagged,
                func.coalesce(func.array_length(Asset.auto_tags, 1), 0) <= 2,
            )
        )
    ).scalar_one()
    return {"tagged_total": tagged_total, "low_hit": low_hit}


async def load_tag_coverage(session: AsyncSession) -> dict[str, float]:
    """每个现有标签的覆盖率 share:它打在多少比例的已打标作品上(两位小数)。

    分母 = `auto_tags IS NOT NULL`(已打标,含空数组)且 `source='generated'`、未软删的
    资产数;分子 = unnest 后每词出现次数。空库返回 {}。喂给裁决官识别「大桶」。
    """
    from sqlalchemy import and_, func, select

    from app.models import Asset

    tagged = and_(
        Asset.source == "generated",
        Asset.deleted_at.is_(None),
        Asset.auto_tags.isnot(None),
    )
    total_sq = select(func.count()).select_from(Asset).where(tagged).scalar_subquery()
    sub = select(func.unnest(Asset.auto_tags).label("w")).where(tagged).subquery()
    rows = (await session.execute(select(sub.c.w, func.count(), total_sq).group_by(sub.c.w))).all()
    return {w: round(n / total, 2) for w, n, total in rows}


def big_bucket_words(coverage: Mapping[str, float]) -> list[str]:
    """share ≥ BIG_BUCKET_SHARE 的词,按 share 降序、同分按词面。"""
    return [
        w
        for w, s in sorted(coverage.items(), key=lambda kv: (-kv[1], kv[0]))
        if s >= BIG_BUCKET_SHARE
    ]


def build_adjudicator_messages(
    taxonomy: TaxonomyView,
    candidates: list[SuggestionCandidate],
    coverage: Mapping[str, float] | None = None,
) -> list[dict[str, Any]]:
    """裁决官消息:system 带现有词表(可附每词 share)+ 纳词准则,user 带候选(附次数)。

    根据 BIG_BUCKET_SHARE 判断覆盖率。高覆盖率标签下的高频、
    有区分度的子类 admit;纯同义替换 reject;同一概念多写法只留一个规范词面;
    过细/纯修饰词/拿不准 reject。`coverage=None` 时词表仍按旧格式只列词面。
    """
    if coverage is None:
        vocab = json.dumps(taxonomy.axes, ensure_ascii=False)
        bucket_note = "现有词表按轴列出;覆盖面很宽、几乎每张作品都中的词是「大桶」,需要往下拆。"
    else:
        vocab = json.dumps(
            {
                axis: [{"word": w, "share": round(coverage.get(w, 0.0), 2)} for w in words]
                for axis, words in taxonomy.axes.items()
            },
            ensure_ascii=False,
        )
        bucket_note = (
            "现有词表按轴列出,每个词的 share 是它当前打在多少比例的已打标作品上(0~1);"
            f"share ≥ {BIG_BUCKET_SHARE:.2f} 的词是「大桶」——几乎每张都中、筛选没有区分度,"
            "需要往下拆。"
        )
    cand = json.dumps(
        [{"word": c.word, "axis": c.axis, "count": c.count} for c in candidates],
        ensure_ascii=False,
    )
    system = (
        "你是游戏美术素材标签词表的管理员。候选词来自打标模型对大量作品的新词建议(附出现次数)。"
        f"\n{bucket_note}\n"
        "对每个候选给出 admit 或 reject,按以下准则:\n"
        "1. 拆大桶:候选是某个大桶内高频、且与桶内其他子类有区分度的子风格/子色调/子用途 → admit,"
        "rationale 注明父词(例:充气玩具感 / 硬表面卡通 / 微缩场景 之于 3D卡通/玩具渲染;"
        "糖果色 / 马卡龙 / 柔光 之于 明亮·暖色调;产品展示 之于 素材元素·宣传图/海报)。\n"
        "2. 纯同义替换(换个说法指同一东西,拆不开桶)→ reject,rationale 注明该用哪个现有词。\n"
        "3. 同一概念的多个写法(马卡龙 / 马卡龙配色 / 马卡龙色系;玩具质感 / 玩具渲染 / 玩具风)"
        "只 admit 一个规范词面(最常用且最简洁的),其余 reject 并注明规范词。\n"
        "4. 粒度过细(具体品种/型号/单一造型细节如 倒圆角)、纯修饰词(如 电影级光影)、"
        "拿不准 → reject。\n"
        "5. rationale ≤ 30 字。只能从候选里挑,不能造词。\n"
        '只输出 JSON 数组,元素 {"word":"","axis":"","decision":"admit|reject","rationale":""}。'
        f"\n现有词表: {vocab}"
    )
    return [
        {"role": "system", "content": system},
        {"role": "user", "content": f"候选词: {cand}"},
    ]


_DECISION_OBJECT_RE = re.compile(r"\{[^{}]*\}")


def _salvage_decision_objects(raw: str) -> list[Any]:
    """整段数组解析失败时逐个 `{...}` 抢救(生产 2026-09-03:裁决官正文被 max_tokens 截断,
    尾部只剩半个元素,前面几十条完整裁决不该跟着作废)。抢救不到一个完整对象才放弃。"""
    items: list[Any] = []
    for m in _DECISION_OBJECT_RE.finditer(raw):
        try:
            items.append(json.loads(m.group(0)))
        except ValueError:
            continue
    return items


def parse_adjudicator_decisions(content: str) -> list[AdjudicationDecision]:
    raw = _FENCE_RE.sub("", content.strip()).strip()
    try:
        data = json.loads(raw)
        assert isinstance(data, list)
    except (ValueError, AssertionError) as exc:
        # 只对「本来是数组、被截断」的输出抢救;整段不是数组(返回了单个对象/散文)照旧抛
        data = _salvage_decision_objects(raw) if raw.startswith("[") else []
        if not data:
            raise AutoTagParseError(f"unparseable adjudicator output: {exc}") from exc
        logger.warning("adjudicator_output_salvaged: objects=%d error=%s", len(data), exc)
    out: list[AdjudicationDecision] = []
    for item in data:
        if not isinstance(item, dict):
            continue
        word, axis = item.get("word"), item.get("axis")
        decision = item.get("decision")
        if isinstance(word, str) and isinstance(axis, str) and decision in ("admit", "reject"):
            out.append(
                AdjudicationDecision(
                    word=word,
                    axis=axis,
                    decision=decision,
                    rationale=str(item.get("rationale", ""))[:512],
                )
            )
    return out
