"""智能标签受控词表:代码只留 v1 种子,运行时真源在 auto_tag_taxonomy 表。spec §4.2/§5。"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AutoTagWord, AutoTagWordDecision

AXES: tuple[str, ...] = ("用途", "风格", "色调")
MAX_WORD_LEN = 12
# 2026-09-03 三轴一次扩到 ~95 词(40 词对 10.76 万张同质作品无区分度,3D卡通/玩具渲染
# 打在 92% 上),100 的旧上限留不出纳词 cron 的余量;「内容」轴走 keywords 不占词表。
MAX_TOTAL_WORDS = 200

# spec §5 词表初稿 v1(按生产 prompt 画像定制);「主体」轴 M2 起退役(见
# 2026-09-02 M2 spec §3)——自由名词含上位词链,交给 `assets.keywords` 走搜索框。
SEED_TAXONOMY: dict[str, list[str]] = {
    "用途": [
        "角色设定/立绘",
        "三视图",
        "图标",
        "UI/界面",
        "宣传图/海报",
        "广告分镜",
        "关卡/棋盘",
        "头像/头像框",
        "表情",
        "素材元素",
        "图案/贴图",
    ],
    "风格": [
        "3D卡通/玩具渲染",
        "Q版",
        "欧美卡通",
        "写实",
        "厚涂",
        "像素风",
        "赛博朋克/霓虹",
        "手绘线稿",
        "水墨",
        "水彩",
        "低多边形",
        "扁平/矢量",
        "黏土/毛毡",
    ],
    "色调": ["明亮", "暗黑", "高饱和", "低饱和", "冷色调", "暖色调", "治愈/温馨", "华丽/金光"],
}


@dataclass(frozen=True)
class TaxonomyView:
    version: int
    axes: dict[str, list[str]]
    all_words: frozenset[str]


def word_format_valid(word: str) -> bool:
    """词面硬校验:长度 ≤12 字 + 不含冒号/逗号 + 不含空白。纳词 cron 与批量纳词脚本共用。

    spec §4.8 #3。冒号是"轴:词"分隔符;逗号是 discover feed `tag=` 筛选参数的
    分隔符(`?tag=a,b` AND 语义)——纳入的词若含逗号,会被误拆成多个筛选词。
    """
    if not (0 < len(word) <= MAX_WORD_LEN):
        return False
    if ":" in word or "：" in word or "," in word or "，" in word:
        return False
    return not any(ch.isspace() for ch in word)


class TaxonomyWordError(ValueError):
    """批量纳词输入不合法(轴名 / 词面 / 同词跨轴 / 容量):整批拒绝,不写任何行。"""


@dataclass(frozen=True)
class AdmitWordsResult:
    before_version: int
    after_version: int
    total_before: int
    total_after: int
    added: tuple[tuple[str, str], ...]
    """(axis, word),按输入顺序。"""
    skipped: tuple[tuple[str, str, str], ...]
    """(axis, word, 词表里现有的 axis):已在词表的词一律跳过,不改轴不升版本。"""
    dry_run: bool


async def admit_words(
    session: AsyncSession,
    words_by_axis: Mapping[str, Sequence[str]],
    *,
    rationale: str,
    source: str = "manual",
    dry_run: bool = False,
) -> AdmitWordsResult:
    """运维批量纳词(词表大改,如 2026-09-03 三轴一次扩到 ~95 词后全量重打)。

    与 `evolve_auto_tag_taxonomy` 的区别:不经裁决官、不看候选频次、不受每轮 ≤5 上限;
    同批新词统一 `version_added = 当前版本 + 1`(只升一个版本,backfill 谓词按版本
    落后重扫一次即可);同时写 admit 台账(覆盖既有 reject)防同名词再被纳词 cron
    送审。全部校验通过才写、一次事务;任何一项不合法整批拒绝。没有新词时不升版本。
    """
    problems: list[str] = []
    requested: dict[str, str] = {}
    for axis, words in words_by_axis.items():
        if axis not in AXES:
            problems.append(f"非法轴 {axis!r}(仅支持 {'/'.join(AXES)})")
            continue
        for raw in words:
            word = raw.strip()
            if not word_format_valid(word):
                problems.append(
                    f"词面不合法 {axis}:{raw!r}(须 1-{MAX_WORD_LEN} 字,不含逗号/冒号/空白)"
                )
                continue
            prev_axis = requested.get(word)
            if prev_axis is not None and prev_axis != axis:
                problems.append(f"同一词面出现在两个轴 {prev_axis}/{axis}:{word!r}")
                continue
            requested[word] = axis
    if problems:
        raise TaxonomyWordError("；".join(problems))

    taxonomy = await load_taxonomy(session)
    # word 是主键,退役轴残留行也会撞 PK,所以按全表(而非 all_words)判"已存在"。
    existing = {
        row.word: row.axis for row in (await session.execute(select(AutoTagWord))).scalars()
    }
    added = tuple((axis, word) for word, axis in requested.items() if word not in existing)
    skipped = tuple(
        (axis, word, existing[word]) for word, axis in requested.items() if word in existing
    )
    total_before = len(taxonomy.all_words)
    total_after = total_before + len(added)
    if total_after > MAX_TOTAL_WORDS:
        raise TaxonomyWordError(
            f"词表容量超限:现有 {total_before} + 新增 {len(added)} = {total_after}"
            f" > {MAX_TOTAL_WORDS}"
        )
    after_version = taxonomy.version + 1 if added else taxonomy.version

    if added and not dry_run:
        rationale = rationale[:512]
        session.add_all(
            AutoTagWord(
                word=word,
                axis=axis,
                version_added=after_version,
                source=source,
                rationale=rationale,
            )
            for axis, word in added
        )
        decisions = pg_insert(AutoTagWordDecision).values(
            [
                {"word": word, "axis": axis, "decision": "admit", "rationale": rationale}
                for axis, word in added
            ]
        )
        await session.execute(
            decisions.on_conflict_do_update(
                index_elements=["word"],
                set_={
                    "axis": decisions.excluded.axis,
                    "decision": decisions.excluded.decision,
                    "rationale": decisions.excluded.rationale,
                },
            )
        )
        await session.commit()

    return AdmitWordsResult(
        before_version=taxonomy.version,
        after_version=after_version,
        total_before=total_before,
        total_after=total_after,
        added=added,
        skipped=skipped,
        dry_run=dry_run,
    )


async def load_taxonomy(session: AsyncSession, *, seed_if_empty: bool = True) -> TaxonomyView:
    """读运行时词表;空表时懒种子(mirror ensure_default_project 懒创建范式)。

    并发双 seed 防护:两个 worker/请求同时首次调用都会看到空表并尝试插种子,
    普通 `session.add` + commit 在此刻会撞 `word` 主键 IntegrityError 逃出
    未捕获异常。改用批量 `INSERT ... ON CONFLICT (word) DO NOTHING`(mirror
    `project_service.ensure_default_project` 的懒创建范式),竞态双方都能
    安全提交,谁先谁后无所谓,之后统一重新查一遍拿到完整词表。
    """
    rows = (await session.execute(select(AutoTagWord))).scalars().all()
    if not rows and seed_if_empty:
        values = [
            {"word": w, "axis": axis, "version_added": 1, "source": "seed"}
            for axis, words in SEED_TAXONOMY.items()
            for w in words
        ]
        await session.execute(
            pg_insert(AutoTagWord).values(values).on_conflict_do_nothing(index_elements=["word"])
        )
        await session.commit()
        rows = (await session.execute(select(AutoTagWord))).scalars().all()
    axes: dict[str, list[str]] = {a: [] for a in AXES}
    live_rows = [r for r in rows if r.axis in axes]  # 退役轴(如"主体")的残留行不参与
    for r in sorted(live_rows, key=lambda r: (r.version_added, r.word)):
        axes[r.axis].append(r.word)
    version = (
        await session.execute(
            select(func.max(AutoTagWord.version_added)).where(AutoTagWord.axis.in_(AXES))
        )
    ).scalar() or 1
    return TaxonomyView(version=version, axes=axes, all_words=frozenset(r.word for r in live_rows))
