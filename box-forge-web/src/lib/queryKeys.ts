/**
 * TanStack Query key 登记表：定义与「是否嵌项目归属」的声明同址。
 *
 * 背景：项目名 / 色 / 图标由后端 JOIN 后反规范化嵌进列表项（DiscoverItem / FavoriteItem /
 * AssetPreviewOut / PromptTemplateOut …），前端缓存了旧值；管理中心改项目后，所有这类
 * 缓存必须一并失效。此前失效集是 useProjects.ts 里一张「靠人记」的数组，新增带
 * project_name 的 query 漏登记就会残留旧归属（2026-06-18 我的作品、2026-08-26 风格库两次）。
 *
 * 现在：在这里用 `define({ projectScoped: true })` 声明一次，`PROJECT_DEPENDENT_QUERY_KEYS`
 * 由登记表派生，不再另维护一份清单。新 query 的 key 请在此登记；ESLint
 * `no-restricted-syntax` 禁止在登记表之外写字面量 `queryKey: ["…"]`。
 *
 * 同理，响应里嵌了来源画布引用的 key（作品的 canvas_ref 画布名称、模版的 source_canvas_id
 * 「能否打开源画布」等）用 `canvasSourceScoped: true` 声明，画布改名 / 删除后失效
 * `CANVAS_SOURCE_QUERY_KEYS`（同样由登记表派生）。
 *
 * 这是结构化约束 + 回归测试（useProjects.test / queryKeys.test），不是类型级保证——
 * 仍可能有人绕过登记表手写 key，review 时留意。
 */

export interface QueryKeyDef<K extends readonly unknown[] = readonly unknown[]> {
  readonly key: K;
  /** 响应里嵌了 project_name / project_color / project_icon_url，项目改动后须失效。 */
  readonly projectScoped: boolean;
  /** 响应里嵌了来源画布引用（作品 canvas_ref 的画布名称、模版 source_canvas_id 能否打开源画布等），画布改名 / 删除后须失效。 */
  readonly canvasSourceScoped: boolean;
  readonly note: string;
}

function define<const K extends readonly unknown[]>(
  key: K,
  opts: { projectScoped?: boolean; canvasSourceScoped?: boolean; note: string },
): QueryKeyDef<K> {
  return {
    key,
    projectScoped: opts.projectScoped ?? false,
    canvasSourceScoped: opts.canvasSourceScoped ?? false,
    note: opts.note,
  };
}

export const QUERY_KEYS = {
  assetDownloadUrl: define(["asset-download-url"], { note: "参考图下载地址与尺寸" }),
  referenceImageMetadata: define(["reference-image-metadata"], { note: "本人参考图权威尺寸与 TIFF 预览，按会话隔离" }),
  // ---- 项目列表选择器（各自缓存一份 /api/v1/projects 结果，staleTime 30 分钟）
  adminProjects: define(["admin", "projects"], {
    projectScoped: true,
    note: "管理中心项目列表",
  }),
  projectContext: define(["projects", "active"], {
    projectScoped: true,
    note: "生成页项目归属选择",
  }),
  activeProjects: define(["active-projects"], {
    projectScoped: true,
    note: "prompt 库 / 管理中心用量 picker",
  }),

  // ---- 反规范化嵌入项目归属的列表 / 详情
  generationDetail: define(["generation"], {
    projectScoped: true,
    note: "当前生成页 / 单个任务详情",
  }),
  generations: define(["generations"], {
    projectScoped: true,
    canvasSourceScoped: true,
    note: "我的作品 / 首页 strip / 作品挑选 modal",
  }),
  libraryProjectFacets: define(["library", "project-facets"], {
    projectScoped: true,
    note: "我的作品项目筛选 chip",
  }),
  discover: define(["discover"], {
    projectScoped: true,
    note: "发现页 feed + stats + 项目 / 团队筛选",
  }),
  favoritesFeed: define(["favorites", "feed"], {
    projectScoped: true,
    canvasSourceScoped: true,
    note: "收藏 feed",
  }),
  homeInspiration: define(["home-inspiration"], {
    projectScoped: true,
    note: "首页灵感墙",
  }),
  adminUsage: define(["admin", "usage"], {
    projectScoped: true,
    canvasSourceScoped: true,
    note: "管理中心用量统计 + 用户作品页",
  }),
  promptTemplates: define(["prompt-templates"], {
    projectScoped: true,
    note: "提示词风格库（PromptTemplateOut.project_name 嵌进卡片）",
  }),

  // ---- 不嵌项目归属的 key（登记以便 lint 规则有家可回）
  discoverFeed: define(["discover", "feed"], { note: "发现页 feed 分页" }),
  discoverStats: define(["discover", "stats"], { note: "发现页总数 chips" }),
  discoverTeams: define(["discover", "teams"], { note: "发现页团队筛选项" }),
  discoverProjects: define(["discover", "projects"], { note: "发现页项目筛选项" }),
  discoverTags: define(["discover", "tags"], { note: "发现页标签词表+计数" }),
  discoverKeywords: define(["discover", "keywords"], { note: "发现页关键词联想" }),
  discoverFacets: define(["discover", "facets"], {
    note: "发现页顺藤摸瓜 facets（独立于 feed 的请求：作品先回、chip 后到）",
  }),
  favoritesIds: define(["favorites", "ids"], { note: "当前用户收藏 id 集合" }),
  collections: define(["collections"], { note: "收藏夹列表" }),
  libraryList: define(["generations", "library"], { note: "我的作品分页（generations 前缀下）" }),
  inFlightGenerations: define(["generations", "in-flight"], {
    note: "顶栏后台任务火焰 + 生成页空画布续接横幅（generations 前缀下）",
  }),
  generationFeed: define(["generations", "feed"], {
    projectScoped: true,
    note: "生成页作品流（嵌项目归属；generations 前缀下，完成事件 / 删除同步自动覆盖）",
  }),
  adminFeatures: define(["admin", "features"], { note: "功能目录；按查看者与本地会话隔离" }),
  featureAccessList: define(["admin", "feature-access-list"], { note: "功能开放范围；含查看者与过滤条件" }),
  userFeatureAccess: define(["admin", "user-feature-access"], { note: "成员功能权限" }),
  teamFeatureAccess: define(["admin", "team-feature-access"], { note: "二级团队功能权限" }),
  authMe: define(["auth", "me"], {
    note: "当前登录用户 /auth/me（useCurrentUserSync；管理中心改了自己的团队 / 画布开通后失效）",
  }),
  canvasList: define(["canvas", "list"], {
    projectScoped: true,
    note: "画布：我的画布列表（首页卡片 / 侧栏；嵌画布项目归属）",
  }),
  canvasDoc: define(["canvas", "doc"], {
    projectScoped: true,
    note: "画布：单张画布（快照 + seq + 画布项目归属）",
  }),
  canvasAssetPreviews: define(["canvas", "asset-previews"], {
    note: "画布：节点上素材的预览信息（卡片图 / 尺寸 / 可用性）",
  }),
  canvasLibrary: define(["canvas", "library"], { note: "画布：资源库选择弹窗（按页签分页）" }),
  canvasNodeRunLocation: define(["canvas", "node-run-location"], {
    note: "画布：节点运行 → 所在画布与节点（通知 / 在途跳转）",
  }),
  canvasModels: define(["canvas", "models"], {
    note: "画布：模型目录（系列 + 输入模式；按用户 / 角色 / 二级团队分缓存，GET /canvas/models）",
  }),
  canvasState: define(["canvas", "state"], {
    note: "画布：运行状态投影（GET /canvases/{id}/state；运行事件局部更新 + 防抖重读）",
  }),
  canvasPreview: define(["canvas", "preview"], {
    note: "画布：单节点运行前检查（POST runs/preview；按节点 + 画布版本 + 状态更新时间）",
  }),
  canvasTemplates: define(["canvas", "templates"], {
    note: "画布：模版相关查询的公共前缀（发布 / 更新 / 改名 / 删除后一次失效列表、详情、示例预览、示例文本）",
  }),
  canvasTemplateList: define(["canvas", "templates", "list"], {
    canvasSourceScoped: true,
    note: "画布：模版库列表（全部 / 我的、搜索、分页；嵌 source_canvas_id，源画布删除后「打开源画布」要消失）",
  }),
  canvasTemplateDetail: define(["canvas", "templates", "detail"], {
    canvasSourceScoped: true,
    note: "画布：模版详情（快照、示例、模型问题；嵌 source_canvas_id，同上）",
  }),
  canvasTemplateAssetPreviews: define(["canvas", "templates", "asset-previews"], {
    note: "画布：模版示例文件的预览（同源地址约 1 小时有效，按时重取）",
  }),
  canvasTemplateAssetText: define(["canvas", "templates", "asset-text"], { note: "画布：模版文本示例全文" }),
  canvasPublishPreview: define(["canvas", "template-publish-preview"], {
    note: "画布：发布弹窗的公开素材清单（每次打开重取）",
  }),
  canvasTemplateEdit: define(["canvas", "template-edit"], {
    note: "画布：模版编辑器正在编辑的那一份详情（第 4 批 4b）。不在模版前缀下：发布、更新、重命名、删除后的失效碰不到它，编辑中不会被重读覆盖；只在打开、保存成功、点「重新载入」时换",
  }),
  adminCanvasTemplates: define(["admin", "canvas-templates"], {
    note: "管理中心「画布模版」列表（第 4 批 4b；发布、更新、编辑、重命名、删除后随 invalidateTemplates 一起失效；不嵌项目归属）",
  }),
  referenceVideoMetadata: define(["reference-video-metadata"], {
    note: "参考视频服务端权威元数据；按 asset id、用户与本地会话隔离",
  }),
  assetText: define(["asset-text"], { note: "文本作品全文（GET /assets/{id}/text）" }),
  assetUrl: define(["asset-url"], { note: "单个作品的下载 / 缩略图地址" }),
} as const satisfies Record<string, QueryKeyDef>;

/** 失效全部「嵌项目归属」缓存时用（项目 CRUD / 作品改归属）。由登记表派生，不要手写。 */
export const PROJECT_DEPENDENT_QUERY_KEYS: readonly (readonly unknown[])[] = Object.values(
  QUERY_KEYS,
)
  .filter((def) => def.projectScoped)
  .map((def) => def.key);

/** 失效全部「嵌来源画布引用」缓存时用（画布改名 / 删除）。由登记表派生，不要手写。 */
export const CANVAS_SOURCE_QUERY_KEYS: readonly (readonly unknown[])[] = Object.values(QUERY_KEYS)
  .filter((def) => def.canvasSourceScoped)
  .map((def) => def.key);
