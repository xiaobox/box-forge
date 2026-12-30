import { useMutation, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { CANVAS_SOURCE_QUERY_KEYS, QUERY_KEYS } from "../../../lib/queryKeys";
import { createCanvas, deleteCanvas, duplicateCanvas, patchCanvas } from "../api";
import type { CanvasDoc, CanvasListItem, CanvasListPage } from "../types";

// TanStack Query 5 会给 mutationFn 传第二个参数（mutation 上下文），接口封装只收变量，一律包一层。

/** 画布列表缓存有两种形状：侧栏分页（infinite）与首页最近画布（单页）。 */
type ListCache = CanvasListPage | InfiniteData<CanvasListPage> | undefined;

/** 列表项里跟着画布变的字段（缩略图不在内：列表的缩略图由列表接口给，整份画布里没有）。 */
const LIST_FIELDS = [
  "title",
  "pinned",
  "project_id",
  "project_name",
  "project_color",
  "project_icon_url",
  "created_at",
  "updated_at",
] as const;

function withItem(page: CanvasListPage, item: CanvasListItem): CanvasListPage {
  let changed = false;
  const items = page.items.map((old) => {
    if (old.id !== item.id || LIST_FIELDS.every((key) => old[key] === item[key])) return old;
    changed = true;
    const fields = Object.fromEntries(LIST_FIELDS.map((key) => [key, item[key]])) as Pick<
      CanvasListItem,
      (typeof LIST_FIELDS)[number]
    >;
    return { ...old, ...fields };
  });
  return changed ? { ...page, items } : page;
}

/** 把保存结果 / 重读到的画布并进列表缓存：只改列表里有的那一张、只取列表字段，缩略图沿用列表里的；没变就不换引用。 */
function replaceInList(data: ListCache, item: CanvasListItem): ListCache {
  if (!data) return data;
  if ("pages" in data) {
    const pages = data.pages.map((page) => withItem(page, item));
    return pages.every((page, i) => page === data.pages[i]) ? data : { ...data, pages };
  }
  return withItem(data, item);
}

/** 读到的画布（整份或列表项）同步进侧栏与首页的列表缓存（spec §9.3：名称改了三处同步）。 */
export function syncCanvasInLists(qc: QueryClient, item: CanvasListItem): void {
  qc.setQueriesData<ListCache>({ queryKey: QUERY_KEYS.canvasList.key }, (data) => replaceInList(data, item));
}

/** 删除成功后先从列表缓存里拿掉这一张（删除即时消失就是反馈），再重新拉取校准。 */
function removeFromList(data: ListCache, id: string): ListCache {
  if (!data) return data;
  const drop = (page: CanvasListPage) => ({ ...page, items: page.items.filter((it) => it.id !== id) });
  if ("pages" in data) return { ...data, pages: data.pages.map(drop) };
  return drop(data);
}

/** 画布改名 / 删除后，作品上的「来自画布：…」与能否打开、模版卡片的「打开源画布」要更新（第 3 批 C25）。 */
function invalidateCanvasSources(qc: QueryClient): void {
  for (const key of CANVAS_SOURCE_QUERY_KEYS) void qc.invalidateQueries({ queryKey: key });
}

function useInvalidateList(): () => void {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: QUERY_KEYS.canvasList.key });
}

export function useCreateCanvas() {
  const qc = useQueryClient();
  const invalidate = useInvalidateList();
  return useMutation({
    mutationFn: (body: Parameters<typeof createCanvas>[0]) => createCanvas(body),
    onSuccess: (doc: CanvasDoc) => {
      qc.setQueryData([...QUERY_KEYS.canvasDoc.key, doc.id], doc);
      invalidate();
    },
  });
}

export function usePatchCanvas() {
  const qc = useQueryClient();
  const invalidate = useInvalidateList();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Parameters<typeof patchCanvas>[1] }) => patchCanvas(id, body),
    onSuccess: (item: CanvasListItem, vars) => {
      qc.setQueryData<CanvasDoc>([...QUERY_KEYS.canvasDoc.key, item.id], (old) =>
        old ? { ...old, ...item, thumbnail: old.thumbnail } : old,
      );
      syncCanvasInLists(qc, item);
      invalidate();
      if (vars.body.title !== undefined) invalidateCanvasSources(qc);
    },
  });
}

export function useDeleteCanvas() {
  const qc = useQueryClient();
  const invalidate = useInvalidateList();
  return useMutation({
    mutationFn: (id: string) => deleteCanvas(id),
    onSuccess: (_data, id: string) => {
      qc.removeQueries({ queryKey: [...QUERY_KEYS.canvasDoc.key, id] });
      qc.setQueriesData<ListCache>({ queryKey: QUERY_KEYS.canvasList.key }, (data) => removeFromList(data, id));
      invalidate();
      invalidateCanvasSources(qc);
    },
  });
}

export function useDuplicateCanvas() {
  const invalidate = useInvalidateList();
  return useMutation({ mutationFn: (id: string) => duplicateCanvas(id), onSuccess: invalidate });
}
