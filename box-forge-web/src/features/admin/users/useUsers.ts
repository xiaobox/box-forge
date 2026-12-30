import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  changeUserTeam,
  listUsers,
  updateUserRole,
  updateUserStatus,
  type UserListQuery,
} from "./api";
import { ADMIN_USERS_QUERY_KEY } from "./queryKeys";
import { invalidateFeatureAccess } from "../feature-access/cache";
import type {
  RoleUpdateInput,
  StatusUpdateInput,
  TeamChangeInput,
  UserAdminItem,
} from "../../../lib/types";

export function useUsersQuery(query: UserListQuery) {
  return useQuery({
    queryKey: [
      ...ADMIN_USERS_QUERY_KEY,
      query.q ?? "",
      query.role ?? "all",
      query.team_id ?? "all",
      query.limit ?? 50,
      query.offset ?? 0,
    ],
    queryFn: () => listUsers(query),
    staleTime: 30 * 1000,
    placeholderData: keepPreviousData,
  });
}

/**
 * mutation 成功后等待组织、功能权限及当前账号刷新；成功/失败提示由调用组件按 onSuccess/onError
 * 渲染（仓库无 toast 系统，与 useTeams / useBatchDeleteAssets 同源约定）。
 */
interface MutationCallbacks<TVars> {
  onSuccess?: (data: UserAdminItem, vars: TVars) => void;
  onError?: (error: unknown, vars: TVars) => void;
}

function useUsersInvalidate(): () => Promise<void> {
  const qc = useQueryClient();
  return () => invalidateFeatureAccess(qc);
}

interface UpdateRoleVars {
  id: string;
  payload: RoleUpdateInput;
}

export function useUpdateRole(cb: MutationCallbacks<UpdateRoleVars> = {}) {
  const invalidate = useUsersInvalidate();
  return useMutation({
    mutationFn: ({ id, payload }: UpdateRoleVars) => updateUserRole(id, payload),
    onSuccess: async (data, vars) => {
      await invalidate();
      cb.onSuccess?.(data, vars);
    },
    onError: (error, vars) => cb.onError?.(error, vars),
  });
}

interface ChangeTeamVars {
  id: string;
  payload: TeamChangeInput;
}

export function useChangeTeam(cb: MutationCallbacks<ChangeTeamVars> = {}) {
  const invalidate = useUsersInvalidate();
  return useMutation({
    mutationFn: ({ id, payload }: ChangeTeamVars) => changeUserTeam(id, payload),
    onSuccess: async (data, vars) => {
      await invalidate();
      cb.onSuccess?.(data, vars);
    },
    onError: (error, vars) => cb.onError?.(error, vars),
  });
}

interface UpdateStatusVars {
  id: string;
  payload: StatusUpdateInput;
}

/** 停用自己由后端 409 兜底；成功后统一刷新组织和功能权限投影。 */
export function useUpdateUserStatus(cb: MutationCallbacks<UpdateStatusVars> = {}) {
  const invalidate = useUsersInvalidate();
  return useMutation({
    mutationFn: ({ id, payload }: UpdateStatusVars) => updateUserStatus(id, payload),
    onSuccess: async (data, vars) => {
      await invalidate();
      cb.onSuccess?.(data, vars);
    },
    onError: (error, vars) => cb.onError?.(error, vars),
  });
}
