import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getAssetText } from "../api";
import type { AssetText } from "../../../lib/types";
import { ASSET_TEXT_QUERY_KEY_PREFIX } from "../queryKeys";

const TEXT_STALE_MS = 30 * 60 * 1000;
const COPY_FEEDBACK_MS = 1500;

export function assetTextQueryKey(assetId: string) {
  return [...ASSET_TEXT_QUERY_KEY_PREFIX, assetId] as const;
}

/**
 * 全文从哪读（第 4 批 C48）：画布模版示例不在作品表里，由调用方给出自己的查询键与读法；不给时读作品全文接口。
 */
export interface AssetTextSource {
  queryKey: readonly unknown[];
  load: () => Promise<AssetText>;
}

/** 全文的查询键与读法：给了 source 用它的，否则读作品全文接口。展示与复制共用，保证命中同一份缓存。 */
function textQuery(assetId: string, source: AssetTextSource | null) {
  return {
    queryKey: source?.queryKey ?? assetTextQueryKey(assetId),
    queryFn: source?.load ?? (() => getAssetText(assetId)),
  };
}

/** 文本作品全文。正文生成后不再变化，长缓存。 */
export function useAssetText(assetId: string, enabled = true, source: AssetTextSource | null = null) {
  return useQuery({
    ...textQuery(assetId, source),
    enabled,
    staleTime: TEXT_STALE_MS,
  });
}

export type CopyState = "idle" | "copying" | "copied" | "error";

/** 未命中缓存时写剪贴板：必须在点击的同步阶段被调用（见 useCopyAssetText）。 */
async function writeWhenReady(textPromise: Promise<string>): Promise<void> {
  if (supportsClipboardItem()) {
    try {
      const blob = textPromise.then((text) => new Blob([text], { type: "text/plain" }));
      // 取全文失败时由 clipboard.write 拒绝；这里只防「未处理的 rejection」告警。
      blob.catch(() => {});
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
      return;
    } catch {
      // 不支持 promise 形式的 ClipboardItem、或写入被拒：等全文到手再用 writeText。
      // 若是取全文本身失败，下面的 await 会把原错误抛给调用方。
    }
  }
  await navigator.clipboard.writeText(await textPromise);
}

function supportsClipboardItem(): boolean {
  return typeof ClipboardItem !== "undefined" && typeof navigator.clipboard?.write === "function";
}

/**
 * 取全文写进剪贴板；卡片与详情弹层共用。
 *
 * Safari 要求剪贴板写入发生在用户手势内：先等网络再写入可能被拒。所以：
 * - 复制按钮在 pointerenter / focus 时先 `prefetch`，点击时命中缓存就同步 `writeText`；
 * - 未命中时在点击的同步阶段调用 `clipboard.write`，内容是「取全文」的 promise
 *   （ClipboardItem 接受 promise，手势因此保住）；浏览器不支持或这种写法被拒时，
 *   等全文到手再回落到 `writeText`；
 * - 现取不自动重试，失败立即反馈，用户可再点一次。
 *
 * 给了 source（画布模版示例，C48）时复制也按它取，与展示命中同一份缓存。
 */
export function useCopyAssetText(assetId: string, source: AssetTextSource | null = null) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<CopyState>("idle");
  const timerRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const prefetch = useCallback(() => {
    void queryClient.prefetchQuery({
      ...textQuery(assetId, source),
      staleTime: TEXT_STALE_MS,
      retry: false,
    });
  }, [assetId, queryClient, source]);

  const copy = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setState("copying");
    try {
      // 正文不可变：有缓存就直接用，保证 writeText 与点击处在同一个同步调用栈里。
      const query = textQuery(assetId, source);
      const cached = queryClient.getQueryData<AssetText>(query.queryKey);
      if (cached) {
        await navigator.clipboard.writeText(cached.text);
      } else {
        const textPromise = queryClient
          .fetchQuery({
            ...query,
            staleTime: TEXT_STALE_MS,
            retry: false,
          })
          .then((data) => data.text);
        await writeWhenReady(textPromise);
      }
      setState("copied");
    } catch {
      setState("error");
    } finally {
      inFlightRef.current = false;
    }
    timerRef.current = window.setTimeout(() => setState("idle"), COPY_FEEDBACK_MS);
  }, [assetId, queryClient, source]);

  return { copy, prefetch, state };
}
