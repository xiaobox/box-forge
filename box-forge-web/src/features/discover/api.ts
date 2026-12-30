import { apiJson } from "../../lib/api";
import type {
  DiscoverFacets,
  DiscoverFeedPage,
  DiscoverKeywordsResponse,
  DiscoverStats,
  DiscoverTagsResponse,
  TeamBrief,
} from "./types";

/** feed / facets 两个端点共用的筛选参数（后端也是同一个 dependency 声明）。 */
export interface DiscoverFilterOptions {
  seed: string;
  kind?: "image" | "video" | "digital_human";
  /** 0 个 → 不筛 model;非空数组 → 后端 WHERE Generation.model_id IN (...)。最多 10 个。 */
  modelIds?: string[];
  teamIds?: string[];
  secondaryTeamIds?: string[];
  projectIds?: string[];
  /** 智能标签(中文原词),同轴 OR、跨轴 AND(后端按受控词表分轴)。最多 10 个,每轴最多 5 个。 */
  tags?: string[];
  /** 关键词搜索(多个词用空格连接,整体 1-60 字,语义「同时满足」);未提供或空则不带该参数。 */
  q?: string;
}

export interface FetchDiscoverFeedOptions extends DiscoverFilterOptions {
  cursor?: string;
  limit?: number;
}

function appendDiscoverFilterParams(p: URLSearchParams, opts: DiscoverFilterOptions): void {
  p.set("seed", opts.seed);
  if (opts.kind) p.set("kind", opts.kind);
  if (opts.modelIds && opts.modelIds.length > 0) {
    p.set("model_id", opts.modelIds.join(","));
  }
  if (opts.teamIds && opts.teamIds.length > 0) {
    p.set("team_id", opts.teamIds.join(","));
  }
  if (opts.secondaryTeamIds && opts.secondaryTeamIds.length > 0) {
    p.set("secondary_team_id", opts.secondaryTeamIds.join(","));
  }
  if (opts.projectIds && opts.projectIds.length > 0) {
    p.set("project_id", opts.projectIds.join(","));
  }
  if (opts.tags && opts.tags.length > 0) {
    p.set("tag", opts.tags.join(","));
  }
  if (opts.q) {
    p.set("q", opts.q);
  }
}

export function fetchDiscoverFeed(
  opts: FetchDiscoverFeedOptions,
): Promise<DiscoverFeedPage> {
  const p = new URLSearchParams();
  appendDiscoverFilterParams(p, opts);
  p.set("limit", String(opts.limit ?? 24));
  if (opts.cursor) p.set("cursor", opts.cursor);
  return apiJson<DiscoverFeedPage>(`/api/v1/discover/feed?${p.toString()}`);
}

/** 顺藤摸瓜：与 feed 同一套筛选参数（含 seed,后端按 feed 同序采样）,独立请求让作品先回。 */
export function fetchDiscoverFacets(opts: DiscoverFilterOptions): Promise<DiscoverFacets> {
  const p = new URLSearchParams();
  appendDiscoverFilterParams(p, opts);
  return apiJson<DiscoverFacets>(`/api/v1/discover/facets?${p.toString()}`);
}

export function fetchDiscoverStats(): Promise<DiscoverStats> {
  return apiJson<DiscoverStats>("/api/v1/discover/stats");
}

export function fetchDiscoverTeams(): Promise<TeamBrief[]> {
  return apiJson<TeamBrief[]>("/api/v1/teams");
}

export function fetchDiscoverTags(): Promise<DiscoverTagsResponse> {
  return apiJson<DiscoverTagsResponse>("/api/v1/discover/tags");
}

/** q 为空时后端返回热门 20 个关键词;非空时返回按前缀/子串匹配的联想候选。 */
export function fetchDiscoverKeywords(q: string): Promise<DiscoverKeywordsResponse> {
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  const suffix = p.toString();
  return apiJson<DiscoverKeywordsResponse>(
    `/api/v1/discover/keywords${suffix ? `?${suffix}` : ""}`,
  );
}
