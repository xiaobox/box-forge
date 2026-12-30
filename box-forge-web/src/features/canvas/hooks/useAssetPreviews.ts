import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { userMessage } from "../../../lib/userMessage";
import { getAssetPreviews } from "../api";
import { REF_LIST_KEYS, REF_SINGLE_KEYS } from "../lib/opBuilders";
import { assetOf } from "../lib/refs";
import { useCanvasDocument } from "../store/useCanvasDocument";
import type { CanvasAssetPreview, CanvasSnapshot } from "../types";

/** 一件素材的预览信息，连同取到它的时间（播放 / 原图地址是约 1 小时有效的签名地址）。 */
export interface PreviewEntry {
  preview: CanvasAssetPreview;
  fetchedAt: number;
}
export type PreviewEntries = ReadonlyMap<string, PreviewEntry>;

/**
 * 取到不满这么久的预览直接沿用：画布上加减一件素材只取新的那件，
 * 不把整张画布的地址重签一遍——否则没有卡片图的上传图片会整张原图重新下载、正在播的视频从头开始。
 * 同一个时长也是「加载失败要不要重取」的分界：刚取到的地址失败是文件本身的问题，重取也没用。
 */
export const PREVIEW_REUSE_MS = 20 * 60_000;
const STALE_MS = 10 * 60_000;
const EMPTY_PREVIEWS: ReadonlyMap<string, CanvasAssetPreview> = new Map();

/** 画布上所有要预览的素材：上传 / 资源库节点的素材 + 生成节点的本机附件（去重、排序，作为查询键稳定）。 */
export function collectAssetIds(snapshot: CanvasSnapshot): string[] {
  const ids = new Set<string>();
  for (const node of Object.values(snapshot.nodes)) {
    if ((node.type === "upload" || node.type === "library") && node.data.asset_id) ids.add(node.data.asset_id);
    const data = node.data as unknown as Record<string, unknown>;
    for (const key of REF_LIST_KEYS) {
      const refs = data[key];
      if (!Array.isArray(refs)) continue;
      for (const ref of refs) {
        const id = assetOf(ref);
        if (id) ids.add(id);
      }
    }
    for (const key of REF_SINGLE_KEYS) {
      const id = assetOf(data[key]);
      if (id) ids.add(id);
    }
  }
  return [...ids].sort();
}

/** 快照没换就不重算：写入只换被改到的快照，挪动节点、保存状态变化都不必再扫一遍节点。 */
const idsKeyCache = new WeakMap<CanvasSnapshot, string>();

function assetIdsKey(snapshot: CanvasSnapshot): string {
  let key = idsKeyCache.get(snapshot);
  if (key === undefined) {
    key = collectAssetIds(snapshot).join(",");
    idsKeyCache.set(snapshot, key);
  }
  return key;
}

/** 两份素材 id 串（逗号连接）合并：去重、排序。 */
export function mergeIdsKey(a: string, b: string): string {
  if (!b) return a;
  if (!a) return b;
  return [...new Set([...a.split(","), ...b.split(",")])].sort().join(",");
}

function newestEntries(
  caches: ReadonlyArray<PreviewEntries | undefined>,
  keep: (entry: PreviewEntry) => boolean,
): Map<string, PreviewEntry> {
  const out = new Map<string, PreviewEntry>();
  for (const cache of caches) {
    if (!cache) continue;
    for (const [id, entry] of cache) {
      if (!keep(entry)) continue;
      const current = out.get(id);
      if (!current || entry.fetchedAt > current.fetchedAt) out.set(id, entry);
    }
  }
  return out;
}

/** 各份缓存里同一素材取最新的一条，只留取到不满 PREVIEW_REUSE_MS 的。 */
export function reusableEntries(caches: ReadonlyArray<PreviewEntries | undefined>, now: number): Map<string, PreviewEntry> {
  return newestEntries(caches, (entry) => now - entry.fetchedAt < PREVIEW_REUSE_MS);
}

/** 各份缓存里同一素材取最新的一条，不论早晚（这一批没取到时，拿来照常显示已经取到过的素材）。 */
export function latestEntries(caches: ReadonlyArray<PreviewEntries | undefined>): Map<string, PreviewEntry> {
  return newestEntries(caches, () => true);
}

/**
 * 能沿用的原样带上（对象不变、地址不变），缺的交给接口层一次取——接口层自己去重、跳过空列表、每 200 个一批。
 * fetchedAt 记发请求前的时刻。后端签名有约 5 分钟的分桶缓存，拿到的签名可能早于请求最多 5 分钟
 * （签名有效期也相应多给 5 分钟，从请求时刻算仍有约 1 小时）；沿用上限 20 分钟，余量仍足够。
 */
export async function fetchAssetPreviews(
  canvasId: string,
  ids: readonly string[],
  reusable: PreviewEntries = new Map(),
  now: number = Date.now(),
): Promise<Map<string, PreviewEntry>> {
  const out = new Map<string, PreviewEntry>();
  const missing: string[] = [];
  for (const id of ids) {
    const kept = reusable.get(id);
    if (kept) out.set(id, kept);
    else missing.push(id);
  }
  if (missing.length > 0) {
    const page = await getAssetPreviews(canvasId, missing);
    for (const item of page.items) out.set(item.asset_id, { preview: item, fetchedAt: now });
  }
  return out;
}

export const PREVIEW_FAILED = "素材预览没取到，检查网络后重试";

/**
 * 预览这一批取没取到：没取到时画布顶部一条说明 + 「重试」，卡片里只放安静的占位（不一直停在加载中）；
 * 按了重试、正在重新获取时为 retrying。
 */
export type AssetPreviewsStatus =
  | { state: "ok" }
  | { state: "failed"; message: string; retry: () => void }
  | { state: "retrying" };

const OK: AssetPreviewsStatus = { state: "ok" };
const RETRYING: AssetPreviewsStatus = { state: "retrying" };

export interface AssetPreviewsState {
  /** 按素材 id 查预览；还没取到的不在表里。 */
  previews: ReadonlyMap<string, CanvasAssetPreview>;
  /**
   * 某件素材的播放 / 原图地址加载失败时调用：它的地址取到满 20 分钟、可能已过期，就重取一次
   * （满 20 分钟的一并重签，其余沿用；同时多次调用只发一次请求）；刚取到的地址失败不重取，坏文件不会反复请求。
   * 返回这次是否真的会换来新地址（音频据此决定新地址到了要不要接着播）。
   */
  refreshExpired: (assetId: string) => boolean;
  status: AssetPreviewsStatus;
}

/**
 * 画布上素材的预览信息（卡片图、播放地址、尺寸、是否还能访问）。素材集合变了才取，只取新加的；
 * 取新的时旧表留着，卡片不闪。播放地址约 1 小时有效：不定时刷新（后台页签的定时器会停，
 * 回来时照样过期），而是在媒体加载失败时按需重签（见 refreshExpired）。
 * extraIdsKey：文档之外也要预览的素材（节点的运行产出，第一部分 C7），逗号连接、排好序。
 */
export function useAssetPreviews(canvasId: string, extraIdsKey = ""): AssetPreviewsState {
  const docIdsKey = useCanvasDocument((s) => assetIdsKey(s.snapshot));
  const idsKey = useMemo(() => mergeIdsKey(docIdsKey, extraIdsKey), [docIdsKey, extraIdsKey]);
  const queryClient = useQueryClient();
  const queryKey = useMemo(
    () => [...QUERY_KEYS.canvasAssetPreviews.key, canvasId, idsKey] as const,
    [canvasId, idsKey],
  );
  const query = useQuery({
    queryKey,
    queryFn: () => {
      const now = Date.now();
      const cached = queryClient.getQueriesData<PreviewEntries>({
        queryKey: [...QUERY_KEYS.canvasAssetPreviews.key, canvasId],
      });
      const reusable = reusableEntries(
        cached.map(([, data]) => data),
        now,
      );
      return fetchAssetPreviews(canvasId, idsKey.split(","), reusable, now);
    },
    enabled: idsKey !== "",
    staleTime: STALE_MS,
    // 素材集合变了保留同张画布的旧表；切画布不能沿用另一张的可见素材。
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[QUERY_KEYS.canvasAssetPreviews.key.length] === canvasId ? previous : undefined,
  });
  const { data, isError, error, isFetching, errorUpdateCount, dataUpdatedAt, refetch } = query;
  // 按「重试」时记下当时的失败次数与取到的时刻：之后既没新失败、也没取到，且正在取，就是「重新获取中」。
  // （没有数据时重新取，查询会先回到 pending、isError 变 false，不能只看 isError。）
  const [retryFrom, setRetryFrom] = useState<{ canvasId: string; key: string; errors: number; dataAt: number } | null>(null);
  const retrying =
    isFetching &&
    retryFrom !== null &&
    retryFrom.canvasId === canvasId &&
    retryFrom.key === idsKey &&
    retryFrom.errors === errorUpdateCount &&
    retryFrom.dataAt === dataUpdatedAt;
  // 这一批没取到（或正在重试）时，已经取到过的素材照常显示（取自这张画布的其他缓存），只有没取到过的报失败
  const entries = useMemo(
    () =>
      data ??
      (isError || retrying
        ? latestEntries(
            queryClient
              .getQueriesData<PreviewEntries>({ queryKey: [...QUERY_KEYS.canvasAssetPreviews.key, canvasId] })
              .map(([, cached]) => cached),
          )
        : undefined),
    [data, isError, retrying, queryClient, canvasId],
  );
  const previews = useMemo<ReadonlyMap<string, CanvasAssetPreview>>(
    () => (entries ? new Map([...entries].map(([id, entry]) => [id, entry.preview])) : EMPTY_PREVIEWS),
    [entries],
  );
  const failed = isError && !isFetching;
  const status = useMemo<AssetPreviewsStatus>(() => {
    if (failed) {
      return {
        state: "failed",
        message: userMessage(error, PREVIEW_FAILED),
        retry: () => {
          setRetryFrom({ canvasId, key: idsKey, errors: errorUpdateCount, dataAt: dataUpdatedAt });
          void refetch();
        },
      };
    }
    return retrying ? RETRYING : OK;
  }, [failed, retrying, error, refetch, canvasId, idsKey, errorUpdateCount, dataUpdatedAt]);
  // 查询键随素材集合变（每来一件新作品都变）：回调读最新的键，自身引用不变——它经 context 传给每张卡片的媒体，
  // 一换引用整棵画布就要跟着重渲染一遍（C26）
  const visibleRef = useRef({ queryKey, idsKey, entries });
  useLayoutEffect(() => {
    visibleRef.current = { queryKey, idsKey, entries };
  }, [queryKey, idsKey, entries]);
  const refreshExpired = useCallback(
    (assetId: string) => {
      const { queryKey: key, idsKey: visibleIds, entries: visibleEntries } = visibleRef.current;
      if (!visibleIds.split(",").includes(assetId)) return false;
      // placeholder 不落新键缓存，仍按卡片实际看到的旧表判断；请求并入当前键。
      const entry = queryClient.getQueryData<PreviewEntries>(key)?.get(assetId) ?? visibleEntries?.get(assetId);
      if (!entry || Date.now() - entry.fetchedAt < PREVIEW_REUSE_MS) return false;
      // 已经在取就并进去（cancelRefetch: false），不重新发
      void queryClient.refetchQueries({ queryKey: key, exact: true }, { cancelRefetch: false });
      return true;
    },
    [queryClient],
  );
  return useMemo(() => ({ previews, refreshExpired, status }), [previews, refreshExpired, status]);
}
