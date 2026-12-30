import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { ApiError } from "../../../lib/api";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { PREVIEW_REUSE_MS, type AssetPreviewsStatus } from "../hooks/useAssetPreviews";
import { isCanvasGoneError, isCanvasUnavailable } from "../lib/canvasUnavailable";
import type {
  CanvasAssetPreview,
  CanvasTemplateDetail,
  CanvasTemplateListPage,
  CanvasTemplateSaveBody,
  TemplatePublishBody,
} from "../types";
import {
  applyTemplate,
  deleteTemplate,
  getTemplate,
  getTemplateAssetPreviews,
  instantiateTemplate,
  listTemplates,
  previewPublish,
  publishTemplate,
  renameTemplate,
  saveTemplate,
  TemplateChanged,
  TemplatePublishStale,
  TemplateUnavailable,
  TemplateVersionConflict,
  type ApplyBody,
  type InstantiateBody,
  type TemplateScope,
} from "./api";
import { templateAssetIds } from "./templateAssets";

export const TEMPLATE_PAGE_SIZE = 24;
const LIST_STALE_MS = 30_000;
/** 示例文件地址约 1 小时有效：45 分钟重取一次，开着的预览不会挂上过期地址。 */
const URL_REFRESH_MS = 45 * 60_000;

export function templateListKey(scope: TemplateScope, q: string) {
  return [...QUERY_KEYS.canvasTemplateList.key, scope, q] as const;
}

export function templateDetailKey(id: string) {
  return [...QUERY_KEYS.canvasTemplateDetail.key, id] as const;
}

/** 模版编辑器正在编辑的那一份（任务 41，C52 / C54）。 */
export function templateEditKey(id: string) {
  return [...QUERY_KEYS.canvasTemplateEdit.key, id] as const;
}

export function templateAssetTextKey(templateId: string, assetId: string) {
  return [...QUERY_KEYS.canvasTemplateAssetText.key, templateId, assetId] as const;
}

export function publishPreviewKey(canvasId: string) {
  return [...QUERY_KEYS.canvasPublishPreview.key, canvasId] as const;
}

/** 发布、更新、改名、删除之后：模版的列表、详情、示例预览、示例文本一次失效（前缀 ["canvas","templates"]）。 */
export function invalidateTemplates(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.canvasTemplates.key });
  // 管理中心「画布模版」列表（第 4 批 4b）同一批变化
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.adminCanvasTemplates.key });
}

/** 模版已删除 / 不能看（服务端一律 404）：删除时等同成功，卡片拿掉、弹窗关上。 */
export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

export function useTemplateList(scope: TemplateScope, q: string) {
  return useInfiniteQuery({
    queryKey: templateListKey(scope, q),
    queryFn: ({ pageParam }) => listTemplates({ scope, q: q || undefined, cursor: pageParam, limit: TEMPLATE_PAGE_SIZE }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    staleTime: LIST_STALE_MS,
    // 换范围、换关键词时先留着上一份列表，不闪骨架
    placeholderData: keepPreviousData,
  });
}

/** 打开预览就重取（模型问题按查看者此刻的权限算）；已删除不重试。 */
export function useTemplateDetail(id: string | null) {
  return useQuery({
    queryKey: templateDetailKey(id ?? ""),
    queryFn: () => getTemplate(id as string),
    enabled: id !== null,
    staleTime: 0,
    retry: (count, error) => !isNotFound(error) && count < 2,
  });
}

/**
 * 模版编辑器取详情（spec §9「不静默覆盖」，C54）：键不在模版前缀下，别处的失效不会重读；不随重连 / 聚焦重读；
 * 离开编辑器即丢缓存（下次打开取最新的）。正在编辑的那一份只在打开、保存成功（写入保存接口返回的详情）、
 * 点「重新载入」时换。打不开（404 / 403）不重试。
 */
export function useTemplateEditDetail(id: string) {
  return useQuery({
    queryKey: templateEditKey(id),
    queryFn: () => getTemplate(id),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    retry: (count, error) => !isCanvasUnavailable(error) && count < 2,
  });
}

export const TEMPLATE_PREVIEW_FAILED = "示例素材的预览没取到，检查网络后重试";

export interface TemplateAssetPreviews {
  /** 按素材 id 查的预览表；详情还没到、或还没取到时为 undefined。 */
  previews: ReadonlyMap<string, CanvasAssetPreview> | undefined;
  /** 这一批取没取到：没取到时预览画布顶部说明并给「重试」，卡片放安静的占位（同编辑页）。 */
  status: AssetPreviewsStatus;
  /**
   * 这一批已经有了结果（取到过，或至少失败过一次）：预览等它再挂画布——卡片按示例的已知尺寸定高，
   * 首屏视角量到的就是最终高度；之后重试、后台重取都不再回到「未就绪」。
   */
  settled: boolean;
  /** 某件示例的播放 / 原图地址加载失败：这批地址取到满 20 分钟（可能已过期）就重取一次，返回会不会换来新地址。 */
  refreshExpired: (assetId: string) => boolean;
}

/**
 * 一张模版全部示例文件的预览（按版本缓存，45 分钟重取地址）。预览自带「取没取到」与重签，
 * 不沿用编辑页的（从编辑页「应用模版」打开时，编辑页的状态与重签对模版示例不适用）。
 */
export function useTemplateAssetPreviews(detail: CanvasTemplateDetail | undefined): TemplateAssetPreviews {
  const query = useQuery({
    queryKey: [...QUERY_KEYS.canvasTemplateAssetPreviews.key, detail?.id ?? "", detail?.version ?? 0],
    queryFn: async () => {
      const { items } = await getTemplateAssetPreviews((detail as CanvasTemplateDetail).id, templateAssetIds(detail as CanvasTemplateDetail));
      return new Map(items.map((item) => [item.asset_id, item]));
    },
    enabled: detail !== undefined,
    staleTime: URL_REFRESH_MS,
    refetchInterval: URL_REFRESH_MS,
  });
  const { data, isError, isFetching, errorUpdatedAt, errorUpdateCount, dataUpdatedAt, refetch } = query;
  // 没有数据时重取，查询先回到 pending（isError 变 false）：上一次结果是失败、又在取，就是「重新获取中」
  const retrying = isFetching && errorUpdatedAt > dataUpdatedAt;
  const failed = isError && !isFetching;
  const status = useMemo<AssetPreviewsStatus>(() => {
    if (failed) return { state: "failed", message: TEMPLATE_PREVIEW_FAILED, retry: () => void refetch() };
    return retrying ? { state: "retrying" } : { state: "ok" };
  }, [failed, retrying, refetch]);
  const refreshExpired = useCallback(
    () => {
      if (dataUpdatedAt === 0 || Date.now() - dataUpdatedAt < PREVIEW_REUSE_MS) return false;
      void refetch({ cancelRefetch: false });
      return true;
    },
    [dataUpdatedAt, refetch],
  );
  return { previews: data, status, settled: data !== undefined || errorUpdateCount > 0, refreshExpired };
}

/** 发布弹窗的公开素材清单：每次打开都重取，不留旧清单。 */
export function usePublishPreview(canvasId: string, enabled: boolean) {
  return useQuery({
    queryKey: publishPreviewKey(canvasId),
    queryFn: () => previewPublish(canvasId),
    enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

export function usePublishTemplate(canvasId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TemplatePublishBody) => publishTemplate(canvasId, body),
    onSuccess: () => invalidateTemplates(qc),
    onError: (error) => {
      // 素材有变化：换上服务端重算的清单（带新的确认依据），作者再看一眼再发
      if (error instanceof TemplatePublishStale) qc.setQueryData(publishPreviewKey(canvasId), error.preview);
      // 原模版刚被改过 / 已不可用：重取发布预览（原模版的最新版本与状态在里面），弹窗就地换上，不必关掉重开
      else if (error instanceof TemplateVersionConflict || error instanceof TemplateUnavailable) {
        void qc.invalidateQueries({ queryKey: publishPreviewKey(canvasId) });
        invalidateTemplates(qc);
      }
    },
  });
}

export function useInstantiateTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: InstantiateBody }) => instantiateTemplate(id, body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.canvasList.key }),
    onError: (error, { id }) => {
      if (error instanceof TemplateChanged) qc.setQueryData(templateDetailKey(id), error.template);
      else if (isNotFound(error)) invalidateTemplates(qc);
    },
  });
}

export function useApplyTemplate(canvasId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ApplyBody) => applyTemplate(canvasId, body),
    // 首页卡片缩略图与更新时间跟着变
    onSuccess: () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.canvasList.key }),
    onError: (error, body) => {
      if (error instanceof TemplateChanged) qc.setQueryData(templateDetailKey(body.template_id), error.template);
      // 模版已删才重取模版；画布已删（同样 404）交给画布的「已不存在」，不动模版缓存
      else if (isNotFound(error) && !isCanvasGoneError(error)) invalidateTemplates(qc);
    },
  });
}

export function useRenameTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title, version }: { id: string; title: string; version: number }) => renameTemplate(id, { title, version }),
    onSuccess: () => invalidateTemplates(qc),
    onError: (error) => {
      // 刚被改过 / 已删除：重取，下次用最新的版本与名称
      if (error instanceof TemplateVersionConflict || isNotFound(error)) invalidateTemplates(qc);
    },
  });
}

type ListCache = InfiniteData<CanvasTemplateListPage> | undefined;

function withoutTemplate(data: ListCache, id: string): ListCache {
  if (!data) return data;
  return { ...data, pages: data.pages.map((page) => ({ ...page, items: page.items.filter((item) => item.id !== id) })) };
}

/** 删除即时从卡片网格消失就是反馈，再重拉校准。 */
function dropTemplate(qc: QueryClient, id: string): void {
  qc.setQueriesData<ListCache>({ queryKey: QUERY_KEYS.canvasTemplateList.key }, (data) => withoutTemplate(data, id));
  qc.removeQueries({ queryKey: templateDetailKey(id) });
  invalidateTemplates(qc);
}

export function useDeleteTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteTemplate(id),
    onSuccess: (_data, id) => dropTemplate(qc, id),
    onError: (error, id) => {
      // 已被别人删掉：结果与删除成功一样，卡片同样拿掉
      if (isNotFound(error)) dropTemplate(qc, id);
    },
  });
}

/** 模版编辑器保存（任务 41）：成功后用返回的最新详情覆盖缓存，再失效模版库与管理中心列表。 */
export function useSaveTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CanvasTemplateSaveBody }) => saveTemplate(id, body),
    onSuccess: (detail) => {
      qc.setQueryData(templateDetailKey(detail.id), detail);
      invalidateTemplates(qc);
    },
  });
}
