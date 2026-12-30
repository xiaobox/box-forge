import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { listAdminTemplates } from "./api";
import type { AdminTemplateScope } from "./types";

export const ADMIN_TEMPLATE_PAGE_SIZE = 30;

export function adminTemplatesKey(scope: AdminTemplateScope, q: string, ownerQ: string) {
  return [...QUERY_KEYS.adminCanvasTemplates.key, scope, q, ownerQ] as const;
}

/** 管理中心「画布模版」列表：偏移游标分页，换条件时留住旧表格不闪。 */
export function useAdminTemplates(scope: AdminTemplateScope, q: string, ownerQ: string) {
  return useInfiniteQuery({
    queryKey: adminTemplatesKey(scope, q, ownerQ),
    queryFn: ({ pageParam }) =>
      listAdminTemplates({
        scope,
        q: q || undefined,
        owner_q: ownerQ || undefined,
        cursor: pageParam,
        limit: ADMIN_TEMPLATE_PAGE_SIZE,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}
