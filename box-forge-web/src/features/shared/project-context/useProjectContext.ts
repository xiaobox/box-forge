import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import type { ActiveProject } from "../../../lib/types";
import { listActiveProjects } from "./api";
import {
  readStoredProjectId,
  writeStoredProjectId,
  reconcileSelected,
} from "./lib/projectContext";

export interface ProjectContext {
  projects: ActiveProject[];
  selectedProjectId: string | null;
  setSelectedProjectId: (id: string | null) => void;
  isLoading: boolean;
}

/** 定义在 lib/queryKeys.ts 登记表（嵌项目归属），这里只做同引用 re-export。 */
export const PROJECT_CONTEXT_QUERY_KEY = QUERY_KEYS.projectContext.key;

export function useProjectContext(): ProjectContext {
  const query = useQuery({
    queryKey: PROJECT_CONTEXT_QUERY_KEY,
    queryFn: listActiveProjects,
    staleTime: 5 * 60_000,
  });
  const [selectedProjectId, setSelected] = useState<string | null>(() =>
    readStoredProjectId(),
  );

  // 列表到达后 reconcile 失效的记忆 id（停用/删除）→ 回落默认项目。
  useEffect(() => {
    if (!query.data) return;
    const next = reconcileSelected(query.data, selectedProjectId);
    if (next !== selectedProjectId) {
      setSelected(next);
      writeStoredProjectId(next);
    }
  }, [query.data, selectedProjectId]);

  const setSelectedProjectId = useCallback((id: string | null) => {
    setSelected(id);
    writeStoredProjectId(id);
  }, []);

  return {
    projects: query.data ?? [],
    selectedProjectId,
    setSelectedProjectId,
    isLoading: query.isLoading,
  };
}
