import { QUERY_KEYS } from "../../lib/queryKeys";

// 定义在 lib/queryKeys.ts 登记表（含「是否嵌项目归属」声明），这里只做同引用 re-export。

/** Library 页用 ["generations","library", {kinds, since, projectIds, origin}]；只走 prefix 时用 LIBRARY_QUERY_KEY_PREFIX。 */
export const LIBRARY_QUERY_KEY_PREFIX = QUERY_KEYS.libraryList.key;
/** 全局 prefix：覆盖 Library / 作品挑选 modal / Home strip 三处缓存。 */
export const GENERATIONS_QUERY_KEY_PREFIX = QUERY_KEYS.generations.key;
/** 单个 generation 详情页 / 当前生成页结果详情。 */
export const GENERATION_DETAIL_QUERY_KEY_PREFIX = QUERY_KEYS.generationDetail.key;

/** 历史保留：单页 useQuery 的固定 key（已废弃，新代码用 LIBRARY_QUERY_KEY_PREFIX + filter）。 */
export const LIBRARY_QUERY_KEY = LIBRARY_QUERY_KEY_PREFIX;

/** Library 项目筛选选项 facet。独立命名空间（非 ["generations",...]），
 *  避免被删除同步的 setQueriesData(["generations"]) 误当作品数组处理。 */
export const LIBRARY_PROJECT_FACETS_QUERY_KEY = QUERY_KEYS.libraryProjectFacets.key;

/** 文本作品全文：["asset-text", assetId]。正文不可变，长缓存。 */
export const ASSET_TEXT_QUERY_KEY_PREFIX = QUERY_KEYS.assetText.key;
/** 单个作品下载地址：["asset-url", assetId]，与 AssetCard / AssetPreviewModal 共用缓存。 */
export const ASSET_URL_QUERY_KEY_PREFIX = QUERY_KEYS.assetUrl.key;
