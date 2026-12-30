import { useMutation, useQueryClient } from "@tanstack/react-query";
import { correctGenerationProject } from "../../shared/project-context/api";
import { invalidateProjectDependentQueries } from "../../admin/projects/useProjects";
import type { Generation } from "../../../lib/types";

/** 把一次锻造改归到另一个项目。成功后失效全部「嵌项目归属」缓存
 *  （复用项目 CRUD 的同一套失效集），保证我的作品 / 发现页 / 收藏等即时刷新。 */
export function useCorrectProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      generationId,
      projectId,
    }: {
      generationId: string;
      projectId: string;
    }) => correctGenerationProject(generationId, projectId),
    onSuccess: (updated, variables) => {
      qc.setQueryData<Generation>(["generation", variables.generationId], (existing) =>
        existing ? { ...existing, project_id: updated.project_id } : updated,
      );
    },
    onSettled: () => invalidateProjectDependentQueries(qc),
  });
}
