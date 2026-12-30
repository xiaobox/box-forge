import { useState } from "react";

interface Page<T> { items: T[] }
interface CursorList<T> {
  data?: { pages: Page<T>[] };
  isFetching: boolean;
  isPlaceholderData: boolean;
  hasNextPage: boolean;
  fetchNextPage: () => Promise<{ isError: boolean; data?: { pages: Page<T>[] } }>;
}

/** 保留无限查询的游标缓存，只展示选中的一页；请求成功才前进。 */
export function useCursorPagination<T>(list: CursorList<T>, view: string, waitingForFilters = false) {
  const [selection, setSelection] = useState({ view, index: 0, pending: false });
  const current = selection.view === view ? selection : { view, index: 0, pending: false };
  const pages = list.data?.pages ?? [];
  let index = Math.min(current.index, Math.max(0, pages.length - 1));
  // 删除／撤销重读后，空尾页回退到最近非空页；全部为空时回第一页。
  while (index > 0 && !pages[index]?.items.length) index--;
  if (selection.view !== view || (!list.isFetching && !list.isPlaceholderData && !current.pending && index !== current.index)) {
    setSelection({ ...current, index });
  }
  const items = pages[index]?.items ?? [];
  const disabled = current.pending || list.isFetching || list.isPlaceholderData || waitingForFilters;
  const cachedNext = pages.findIndex((page, pageIndex) => pageIndex > index && page.items.length > 0);
  const canNext = cachedNext !== -1 || list.hasNextPage;
  const previous = () => {
    if (!disabled && index > 0) setSelection({ view, index: index - 1, pending: false });
  };
  // 显示页可在缓存中后退；错误条重试仍续读查询尾部的原失败游标。
  const fetchMore = async () => {
    const request = { view, index, pending: true };
    setSelection(request);
    try {
      const result = await list.fetchNextPage();
      setSelection(active => active !== request ? active : {
        view, index: !result.isError && (result.data?.pages.length ?? 0) > pages.length ? pages.length : index, pending: false,
      });
    } catch {
      setSelection(active => active === request ? { view, index, pending: false } : active);
    }
  };
  const next = async () => {
    if (disabled || !canNext) return;
    if (cachedNext !== -1) {
      setSelection({ view, index: cachedNext, pending: false });
      return;
    }
    await fetchMore();
  };
  const retryNext = async () => {
    if (!disabled && list.hasNextPage) await fetchMore();
  };
  return { items, index, disabled, canPrev: index > 0, canNext, previous, next, retryNext };
}
