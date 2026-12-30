import { useCallback, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

export type DiscoverKind = "all" | "image" | "video" | "digital_human";

// 必须与后端 route /api/v1/discover/feed 的 model_id pattern 一致
// (box-forge-api/app/api/v1/discover.py)。Generation.model_id 直存 logical_id,
// 兼容网关允许路径和版本标签，如 openai/image/org/studio:1。
const MODEL_ID_PATTERN = /^[A-Za-z0-9._:/-]{1,64}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 模型分面最多同时选几个,与后端 model_id 多选上限口径一致。 */
export const MAX_SELECTED_MODELS = 10;
/** 标签受控词表是中文原词,不加字符集 pattern(与后端 discover.py 的 tag query 校验口径一致)。 */
export const MAX_SELECTED_TAGS = 10;
/** 单轴(用途/风格/色调)最多选几个,与总上限分开约束。 */
export const MAX_TAGS_PER_AXIS = 5;
/** 关键词搜索最多几个词(空格连接成一个 ?q=,语义「同时满足」);超出忽略。 */
export const MAX_Q_TERMS = 5;
/** 单个搜索词最大字符数,超出截断。 */
export const MAX_Q_TERM_LENGTH = 30;
/** 整个 q(各词空格连接)最大字符数,与后端 discover.py 的 q 截断口径一致。 */
const MAX_Q_LENGTH = 60;

export interface DiscoverFiltersOptions {
  /** 用于校准 effect:stats 到达后提供;未提供则跳过 model 校准。 */
  availableModelIds?: ReadonlySet<string>;
  /** 用于校准 effect:teams 到达后提供;未提供则跳过 team 校准。 */
  availableTeamIds?: ReadonlySet<string>;
  /** 用于校准 effect:secondary teams 到达后提供;未提供则跳过 subteam 校准。 */
  availableSecondaryTeamIds?: ReadonlySet<string>;
  /** 用于校准 effect:projects 到达后提供;未提供则跳过 project 校准。 */
  availableProjectIds?: ReadonlySet<string>;
  /** 用于校准 effect:标签词表到达后提供;未提供则跳过 tag 校准。 */
  availableTags?: ReadonlySet<string>;
  /**
   * 标签 → 轴 的完整映射(词表全量,由调用方从 useDiscoverTags 的 axes 派生)。
   * toggleTag 计算「该轴已选数」时依赖它 —— 覆盖 URL 带入的已选词(分享链接/刷新),
   * 而不仅是本次会话内通过 add 传入过 axis 的词。
   */
  tagAxisOf?: ReadonlyMap<string, string>;
}

export interface DiscoverFilters {
  kind: DiscoverKind;
  /** 选中的 model_id 集合;空数组 = 不筛 model。按用户选择顺序保存。 */
  modelIds: string[];
  /** 用 Set 加速 FacetDropdown 判断选项选中态。modelIds 同语义,memoized。 */
  selectedSet: ReadonlySet<string>;
  /** 选中的 team_id；空数组 = 不筛 team。UI 语义为单选，数组仅为复用 feed API 形态。 */
  teamIds: string[];
  /** 用 Set 加速 FacetDropdown 判断选项选中态。teamIds 同语义,memoized。 */
  selectedTeamSet: ReadonlySet<string>;
  /** 选中的二级团队 id；空数组 = 不筛二级团队。UI 语义为单选。 */
  secondaryTeamIds: string[];
  /** 用 Set 加速 FacetDropdown 判断二级团队选项选中态。 */
  selectedSecondaryTeamSet: ReadonlySet<string>;
  /** 选中的 project_id 集合(UUID);空数组 = 不筛 project。 */
  projectIds: string[];
  /** 用 Set 加速 FacetDropdown 判断选项选中态。projectIds 同语义,memoized。 */
  selectedProjectSet: ReadonlySet<string>;
  /** 选中的智能标签(受控词表中文原词);空数组 = 不筛标签。最多 MAX_SELECTED_TAGS 个,同轴 OR、跨轴 AND。 */
  tags: string[];
  /** 用 Set 加速 FacetDropdown 判断选项选中态。tags 同语义,memoized。 */
  selectedTagSet: ReadonlySet<string>;
  /** 关键词搜索:各词用单个空格连接(最多 MAX_Q_LENGTH 字);空字符串 = 不筛关键词。 */
  q: string;
  /** 关键词搜索拆成的词列表(q 的另一种视图,按出现顺序,已去重);搜索框按词各显示一枚 token。 */
  qTerms: string[];
  setKind: (k: DiscoverKind) => void;
  /** 切换某个 model_id 的选中状态(toggle 语义);超过 MAX_SELECTED_MODELS 时忽略 add。 */
  toggleModelId: (m: string) => void;
  /** 清空全部 model 多选(给「全部模型」chip 用)。 */
  clearModelIds: () => void;
  /** 切换某个一级 team_id 的选中状态；一级团队单选，并清空二级团队。 */
  toggleTeamId: (id: string, childIds?: readonly string[]) => void;
  /** 切换某个二级团队 id；选中时只筛该二级，取消时恢复父级筛选。 */
  toggleSecondaryTeamId: (id: string, parentId?: string) => void;
  /** 切换某个 project_id 的选中状态。 */
  toggleProjectId: (id: string) => void;
  /** 清空全部 team 多选(给「全部团队」chip 用)。 */
  clearTeamIds: () => void;
  /** 清空二级团队筛选,保留一级团队筛选。 */
  clearSecondaryTeamIds: (parentId?: string) => void;
  /** 清空全部 project 多选(给「全部项目」chip 用)。 */
  clearProjectIds: () => void;
  /**
   * 切换某个标签的选中状态(toggle 语义)。
   * add 时:该词的轴 = 显式 axis 参数,或缺省时从 tagAxisOf 查;轴已知且该轴
   * 已选(含 URL 带入的)达到 MAX_TAGS_PER_AXIS → 忽略;轴未知(两者都拿不到)
   * 只受总上限约束。无论轴是否已知,总选中数达到 MAX_SELECTED_TAGS → 忽略。
   */
  toggleTag: (tag: string, axis?: string) => void;
  /** 清空全部标签多选(给分面下拉「清空」用)。 */
  clearTags: () => void;
  /** 整体覆盖关键词搜索:按空白拆词规范化(trim / 去重 / 单词截断 / 词数上限),空字符串等价于清空。 */
  setQ: (q: string) => void;
  /**
   * 追加一个搜索词(Enter / 选联想 / 点关键词都走这里):trim、单词超过
   * MAX_Q_TERM_LENGTH 截断;已有同词忽略;词数达到 MAX_Q_TERMS 或整体超过
   * MAX_Q_LENGTH 时忽略并保持现状。传入带空白的多词会拆开逐个追加。
   */
  addQueryTerm: (term: string) => void;
  /** 移除某个搜索词,剩余词重新连接;移除最后一个词等价于清空 q。 */
  removeQueryTerm: (term: string) => void;
  /** 清空关键词搜索,保留其它筛选。 */
  clearQ: () => void;
  clearAll: () => void;
}

function parseKind(raw: string | null): DiscoverKind {
  if (raw === "image" || raw === "video" || raw === "digital_human") return raw;
  return "all";
}

/**
 * 解析 URL `?model=a,b,c`:
 * - 逗号分隔
 * - 每项过 pattern 校验,非法 silently drop
 * - dedupe 保留首次出现顺序
 * - 最多 MAX_SELECTED_MODELS 个(超出截断)
 */
function parseModelIds(raw: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    if (!part || seen.has(part)) continue;
    if (!MODEL_ID_PATTERN.test(part)) continue;
    seen.add(part);
    out.push(part);
    if (out.length >= MAX_SELECTED_MODELS) break;
  }
  return out;
}

/**
 * 解析 UUID 列表(逗号分隔),非 UUID silently drop,dedupe。
 */
function parseUuids(raw: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const p = part.trim();
    if (!p || seen.has(p)) continue;
    if (!UUID_PATTERN.test(p)) continue;
    seen.add(p);
    out.push(p);
  }
  return out;
}

function parseSingleUuid(raw: string | null): string[] {
  return parseUuids(raw).slice(0, 1);
}

/**
 * 解析 URL `?tags=动物,Q版`:
 * - 逗号分隔,中文原词不加字符集 pattern(受控词表本身就是校验)
 * - trim 空白、dedupe 保留首次出现顺序
 * - 最多 MAX_SELECTED_TAGS 个(超出截断)
 */
function parseTags(raw: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const p = part.trim();
    if (!p || seen.has(p)) continue;
    seen.add(p);
    out.push(p);
    if (out.length >= MAX_SELECTED_TAGS) break;
  }
  return out;
}

/**
 * 把一串候选词规范成搜索词列表:逐词 trim + 截到 MAX_Q_TERM_LENGTH、去空、去重
 * (保留首次出现顺序);词数达到 MAX_Q_TERMS 或连接后超过 MAX_Q_LENGTH 即停止
 * (后面的词整体忽略)。addQueryTerm / setQ / URL 解析共用这一份口径。
 */
function canonicalizeQTerms(parts: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  let joinedLength = 0;
  for (const part of parts) {
    const term = part.trim().slice(0, MAX_Q_TERM_LENGTH);
    if (!term || seen.has(term)) continue;
    const nextLength = joinedLength + (out.length > 0 ? 1 : 0) + term.length;
    if (out.length >= MAX_Q_TERMS || nextLength > MAX_Q_LENGTH) break;
    seen.add(term);
    out.push(term);
    joinedLength = nextLength;
  }
  return out;
}

/**
 * 解析 URL `?q=`:按空白拆词后走 canonicalizeQTerms。缺省为空数组。
 */
function parseQTerms(raw: string | null): string[] {
  if (!raw) return [];
  return canonicalizeQTerms(raw.split(/\s+/));
}

function parseQ(raw: string | null): string {
  return parseQTerms(raw).join(" ");
}

/**
 * 发现页筛选 hook —— URL 是真源(?kind=&model=&team=&project=)。
 *
 * 多选:`model` URL param 用逗号分隔多个 model_id (例 `?model=veo3,gpt-image-2`)。
 * team/project 用 UUID 列表(逗号分隔)。
 *
 * 校准 effect:available* 集合到达后,把不在集合里的 id 从 URL 剥离。
 */
export function useDiscoverFilters(opts: DiscoverFiltersOptions = {}): DiscoverFilters {
  const {
    availableModelIds,
    availableTeamIds,
    availableSecondaryTeamIds,
    availableProjectIds,
    availableTags,
    tagAxisOf,
  } = opts;
  const [params, setParams] = useSearchParams();

  const rawKind = params.get("kind");
  const rawModel = params.get("model");
  const rawTeam = params.get("team");
  const rawSubteam = params.get("subteam");
  const rawProject = params.get("project");
  const rawTags = params.get("tags");
  const rawQ = params.get("q");

  const kind = parseKind(rawKind);
  const modelIds = useMemo(() => parseModelIds(rawModel), [rawModel]);
  const tags = useMemo(() => parseTags(rawTags), [rawTags]);
  const parsedTeamIds = useMemo(() => parseSingleUuid(rawTeam), [rawTeam]);
  const secondaryTeamIds = useMemo(() => parseSingleUuid(rawSubteam), [rawSubteam]);
  // 一级、二级同时出现在手工/历史 URL 时，查询必须以更具体的二级为准。
  // 有效性校准完成前也先抑制一级，避免短暂向后端发送 OR 组合。
  const teamIds = useMemo(
    () => (secondaryTeamIds.length > 0 ? [] : parsedTeamIds),
    [parsedTeamIds, secondaryTeamIds],
  );
  const projectIds = useMemo(() => parseUuids(rawProject), [rawProject]);
  const selectedSet = useMemo(() => new Set(modelIds), [modelIds]);
  const selectedTeamSet = useMemo(() => new Set(teamIds), [teamIds]);
  const selectedSecondaryTeamSet = useMemo(
    () => new Set(secondaryTeamIds),
    [secondaryTeamIds],
  );
  const selectedProjectSet = useMemo(() => new Set(projectIds), [projectIds]);
  const selectedTagSet = useMemo(() => new Set(tags), [tags]);
  const qTerms = useMemo(() => parseQTerms(rawQ), [rawQ]);
  const q = useMemo(() => qTerms.join(" "), [qTerms]);

  // URL 非法值 → effect 静默清掉(幂等修正)
  useEffect(() => {
    let dirty = false;
    const next = new URLSearchParams(params);
    if (rawKind !== null && parseKind(rawKind) === "all") {
      next.delete("kind");
      dirty = true;
    }
    if (rawModel !== null) {
      const canonical = parseModelIds(rawModel).join(",");
      if (canonical !== rawModel) {
        if (canonical) next.set("model", canonical);
        else next.delete("model");
        dirty = true;
      }
    }
    if (rawTeam !== null) {
      const canonical = parseSingleUuid(rawTeam).join(",");
      if (canonical !== rawTeam) {
        if (canonical) next.set("team", canonical);
        else next.delete("team");
        dirty = true;
      }
    }
    if (rawSubteam !== null) {
      const canonical = parseSingleUuid(rawSubteam).join(",");
      if (canonical !== rawSubteam) {
        if (canonical) next.set("subteam", canonical);
        else next.delete("subteam");
        dirty = true;
      }
    }
    if (rawProject !== null) {
      const canonical = parseUuids(rawProject).join(",");
      if (canonical !== rawProject) {
        if (canonical) next.set("project", canonical);
        else next.delete("project");
        dirty = true;
      }
    }
    if (rawTags !== null) {
      const canonical = parseTags(rawTags).join(",");
      if (canonical !== rawTags) {
        if (canonical) next.set("tags", canonical);
        else next.delete("tags");
        dirty = true;
      }
    }
    if (rawQ !== null) {
      const canonical = parseQ(rawQ);
      if (canonical !== rawQ) {
        if (canonical) next.set("q", canonical);
        else next.delete("q");
        dirty = true;
      }
    }
    if (dirty) setParams(next, { replace: true });
  }, [rawKind, rawModel, rawTeam, rawSubteam, rawProject, rawTags, rawQ, params, setParams]);

  // 校准 effect:availableModelIds 到达后,modelIds 中找不到的 id → 清掉
  useEffect(() => {
    if (!availableModelIds || modelIds.length === 0) return;
    const valid = modelIds.filter((id) => availableModelIds.has(id));
    if (valid.length === modelIds.length) return;
    const next = new URLSearchParams(params);
    if (valid.length > 0) next.set("model", valid.join(","));
    else next.delete("model");
    setParams(next, { replace: true });
  }, [availableModelIds, modelIds, params, setParams]);

  // 校准 effect:availableTeamIds 到达后,teamIds 中找不到的 id → 清掉
  useEffect(() => {
    if (!availableTeamIds || teamIds.length === 0) return;
    const valid = teamIds.filter((id) => availableTeamIds.has(id));
    if (valid.length === teamIds.length) return;
    const next = new URLSearchParams(params);
    if (valid.length > 0) next.set("team", valid.join(","));
    else next.delete("team");
    setParams(next, { replace: true });
  }, [availableTeamIds, teamIds, params, setParams]);

  // 校准 effect:availableSecondaryTeamIds 到达后,secondaryTeamIds 中找不到的 id → 清掉
  useEffect(() => {
    if (!availableSecondaryTeamIds || secondaryTeamIds.length === 0) return;
    const valid = secondaryTeamIds.filter((id) => availableSecondaryTeamIds.has(id));
    if (valid.length === secondaryTeamIds.length) return;
    const next = new URLSearchParams(params);
    if (valid.length > 0) next.set("subteam", valid.join(","));
    else next.delete("subteam");
    setParams(next, { replace: true });
  }, [availableSecondaryTeamIds, secondaryTeamIds, params, setParams]);

  // 二级团队已确认有效后，把组合 URL 规范为 subteam-only。
  // 无效二级由上面的校准 effect 删除，原有 team 则作为回退保留。
  useEffect(() => {
    const secondaryId = secondaryTeamIds[0];
    if (
      rawTeam === null ||
      !secondaryId ||
      !availableSecondaryTeamIds?.has(secondaryId)
    ) {
      return;
    }
    const next = new URLSearchParams(params);
    next.delete("team");
    setParams(next, { replace: true });
  }, [availableSecondaryTeamIds, params, rawTeam, secondaryTeamIds, setParams]);

  // 校准 effect:availableProjectIds 到达后,projectIds 中找不到的 id → 清掉
  useEffect(() => {
    if (!availableProjectIds || projectIds.length === 0) return;
    const valid = projectIds.filter((id) => availableProjectIds.has(id));
    if (valid.length === projectIds.length) return;
    const next = new URLSearchParams(params);
    if (valid.length > 0) next.set("project", valid.join(","));
    else next.delete("project");
    setParams(next, { replace: true });
  }, [availableProjectIds, projectIds, params, setParams]);

  // 校准 effect:availableTags 到达后,tags 中找不到的词(不在受控词表里)→ 清掉
  useEffect(() => {
    if (!availableTags || tags.length === 0) return;
    const valid = tags.filter((t) => availableTags.has(t));
    if (valid.length === tags.length) return;
    const next = new URLSearchParams(params);
    if (valid.length > 0) next.set("tags", valid.join(","));
    else next.delete("tags");
    setParams(next, { replace: true });
  }, [availableTags, tags, params, setParams]);

  const writeModelIds = useCallback(
    (ids: string[]) => {
      const next = new URLSearchParams(params);
      if (ids.length === 0) next.delete("model");
      else next.set("model", ids.join(","));
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  const setKind = useCallback(
    (k: DiscoverKind) => {
      const next = new URLSearchParams(params);
      if (k === "all") next.delete("kind");
      else next.set("kind", k);
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  const toggleModelId = useCallback(
    (m: string) => {
      if (selectedSet.has(m)) {
        writeModelIds(modelIds.filter((id) => id !== m));
      } else if (modelIds.length < MAX_SELECTED_MODELS) {
        writeModelIds([...modelIds, m]);
      }
    },
    [modelIds, selectedSet, writeModelIds],
  );

  const clearModelIds = useCallback(() => {
    writeModelIds([]);
  }, [writeModelIds]);

  const toggleTeamId = useCallback(
    (id: string, _childIds: readonly string[] = []) => {
      const next = new URLSearchParams(params);
      if (teamIds[0] === id && secondaryTeamIds.length === 0) next.delete("team");
      else next.set("team", id);
      next.delete("subteam");
      setParams(next, { replace: true });
    },
    [params, secondaryTeamIds, teamIds, setParams],
  );

  const toggleSecondaryTeamId = useCallback(
    (id: string, parentId?: string) => {
      const next = new URLSearchParams(params);
      if (secondaryTeamIds[0] === id) {
        next.delete("subteam");
        if (parentId) next.set("team", parentId);
      } else {
        next.delete("team");
        next.set("subteam", id);
      }
      setParams(next, { replace: true });
    },
    [params, secondaryTeamIds, setParams],
  );

  const toggleProjectId = useCallback(
    (id: string) => {
      const next = new URLSearchParams(params);
      const current = projectIds;
      const updated = current.includes(id)
        ? current.filter((p) => p !== id)
        : [...current, id];
      if (updated.length === 0) next.delete("project");
      else next.set("project", updated.join(","));
      setParams(next, { replace: true });
    },
    [params, projectIds, setParams],
  );

  const clearTeamIds = useCallback(() => {
    const next = new URLSearchParams(params);
    next.delete("team");
    next.delete("subteam");
    setParams(next, { replace: true });
  }, [params, setParams]);

  const clearSecondaryTeamIds = useCallback((parentId?: string) => {
    const next = new URLSearchParams(params);
    next.delete("subteam");
    if (parentId) next.set("team", parentId);
    setParams(next, { replace: true });
  }, [params, setParams]);

  const clearProjectIds = useCallback(() => {
    const next = new URLSearchParams(params);
    next.delete("project");
    setParams(next, { replace: true });
  }, [params, setParams]);

  const writeTags = useCallback(
    (next: string[]) => {
      const nextParams = new URLSearchParams(params);
      if (next.length === 0) nextParams.delete("tags");
      else nextParams.set("tags", next.join(","));
      setParams(nextParams, { replace: true });
    },
    [params, setParams],
  );

  const toggleTag = useCallback(
    (tag: string, axis?: string) => {
      if (selectedTagSet.has(tag)) {
        writeTags(tags.filter((t) => t !== tag));
        return;
      }
      if (tags.length >= MAX_SELECTED_TAGS) return;
      const thatAxis = axis ?? tagAxisOf?.get(tag);
      if (thatAxis) {
        const axisCount = tags.filter((t) => tagAxisOf?.get(t) === thatAxis).length;
        if (axisCount >= MAX_TAGS_PER_AXIS) return;
      }
      writeTags([...tags, tag]);
    },
    [tags, selectedTagSet, writeTags, tagAxisOf],
  );

  const clearTags = useCallback(() => {
    writeTags([]);
  }, [writeTags]);

  const writeQTerms = useCallback(
    (terms: string[]) => {
      const next = new URLSearchParams(params);
      if (terms.length === 0) next.delete("q");
      else next.set("q", terms.join(" "));
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  const setQ = useCallback(
    (nextQ: string) => {
      writeQTerms(parseQTerms(nextQ));
    },
    [writeQTerms],
  );

  const addQueryTerm = useCallback(
    (term: string) => {
      const next = canonicalizeQTerms([...qTerms, ...term.split(/\s+/)]);
      if (next.length === qTerms.length) return;
      writeQTerms(next);
    },
    [qTerms, writeQTerms],
  );

  const removeQueryTerm = useCallback(
    (term: string) => {
      const next = qTerms.filter((t) => t !== term);
      if (next.length === qTerms.length) return;
      writeQTerms(next);
    },
    [qTerms, writeQTerms],
  );

  const clearQ = useCallback(() => {
    writeQTerms([]);
  }, [writeQTerms]);

  const clearAll = useCallback(() => {
    const next = new URLSearchParams(params);
    next.delete("kind");
    next.delete("model");
    next.delete("team");
    next.delete("subteam");
    next.delete("project");
    next.delete("tags");
    next.delete("q");
    setParams(next, { replace: true });
  }, [params, setParams]);

  return useMemo(
    () => ({
      kind,
      modelIds,
      selectedSet,
      teamIds,
      selectedTeamSet,
      secondaryTeamIds,
      selectedSecondaryTeamSet,
      projectIds,
      selectedProjectSet,
      tags,
      selectedTagSet,
      q,
      qTerms,
      setKind,
      toggleModelId,
      clearModelIds,
      toggleTeamId,
      toggleSecondaryTeamId,
      toggleProjectId,
      clearTeamIds,
      clearSecondaryTeamIds,
      clearProjectIds,
      toggleTag,
      clearTags,
      setQ,
      addQueryTerm,
      removeQueryTerm,
      clearQ,
      clearAll,
    }),
    [
      kind,
      modelIds,
      selectedSet,
      teamIds,
      selectedTeamSet,
      secondaryTeamIds,
      selectedSecondaryTeamSet,
      projectIds,
      selectedProjectSet,
      tags,
      selectedTagSet,
      q,
      qTerms,
      setKind,
      toggleModelId,
      clearModelIds,
      toggleTeamId,
      toggleSecondaryTeamId,
      toggleProjectId,
      clearTeamIds,
      clearSecondaryTeamIds,
      clearProjectIds,
      toggleTag,
      clearTags,
      setQ,
      addQueryTerm,
      removeQueryTerm,
      clearQ,
      clearAll,
    ],
  );
}
