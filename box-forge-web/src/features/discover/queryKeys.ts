import { QUERY_KEYS } from "../../lib/queryKeys";

// 定义在 lib/queryKeys.ts 登记表（含「是否嵌项目归属」声明），这里只做同引用 re-export。
export const DISCOVER_QUERY_KEY_PREFIX = QUERY_KEYS.discover.key;
export const DISCOVER_FEED_QUERY_KEY_PREFIX = QUERY_KEYS.discoverFeed.key;
export const DISCOVER_STATS_QUERY_KEY = QUERY_KEYS.discoverStats.key;
export const DISCOVER_TEAMS_QUERY_KEY = QUERY_KEYS.discoverTeams.key;
export const DISCOVER_PROJECTS_QUERY_KEY = QUERY_KEYS.discoverProjects.key;
export const DISCOVER_TAGS_QUERY_KEY = QUERY_KEYS.discoverTags.key;
export const DISCOVER_KEYWORDS_QUERY_KEY = QUERY_KEYS.discoverKeywords.key;
export const DISCOVER_FACETS_QUERY_KEY = QUERY_KEYS.discoverFacets.key;
