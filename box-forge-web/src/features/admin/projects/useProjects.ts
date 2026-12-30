import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  createProject,
  deleteProject,
  listProjects,
  updateProject,
  type ProjectListQuery,
} from "./api";
import type { ProjectCreate, ProjectUpdate } from "../../../lib/types";
import { PROJECT_DEPENDENT_QUERY_KEYS, QUERY_KEYS } from "../../../lib/queryKeys";

export const PROJECTS_QUERY_KEY = QUERY_KEYS.adminProjects.key;

// 增 / 改 / 删项目后需要失效的所有相关 query（项目列表选择器 + 反规范化嵌入项目归属的
// feed / 详情），否则会残留旧项目信息。集合由 lib/queryKeys.ts 登记表的 projectScoped
// 声明派生——新增带 project_name/color/icon_url 的 query 在登记表里声明一次即可，
// 这里不再另维护一份清单。
export { PROJECT_DEPENDENT_QUERY_KEYS };

/** 失效全部「嵌项目归属」缓存。改项目名/色/图标（项目 CRUD）或改某作品归属
 *  （useCorrectProject）都用它，保证失效集单一真源。 */
export function invalidateProjectDependentQueries(qc: QueryClient): void {
  for (const queryKey of PROJECT_DEPENDENT_QUERY_KEYS) {
    void qc.invalidateQueries({ queryKey });
  }
}

export function useProjects(query: ProjectListQuery) {
  return useQuery({
    queryKey: [...PROJECTS_QUERY_KEY, query.search ?? "", query.status ?? "all"],
    queryFn: () => listProjects(query),
    staleTime: 30_000,
  });
}

export function useProjectMutations() {
  const qc = useQueryClient();
  const inval = () => invalidateProjectDependentQueries(qc);
  const create = useMutation({
    mutationFn: (payload: ProjectCreate) => createProject(payload),
    onSettled: inval,
  });
  const update = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: ProjectUpdate }) =>
      updateProject(id, payload),
    onSettled: inval,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteProject(id),
    onSettled: inval,
  });
  return { create, update, remove };
}
