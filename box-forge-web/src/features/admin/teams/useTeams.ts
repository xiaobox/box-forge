import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateFeatureAccess } from "../feature-access/cache";
import {
  bulkAddMembers,
  createPrimary,
  createSecondary,
  deletePrimary,
  deleteSecondary,
  getTeamTree,
  renamePrimary,
  renameSecondary,
  removeMember,
} from "./api";
import { ADMIN_TEAMS_QUERY_KEY } from "./queryKeys";
import type { BulkAddResult } from "./types";

export function useTeamsQuery() {
  return useQuery({
    queryKey: ADMIN_TEAMS_QUERY_KEY,
    queryFn: getTeamTree,
    staleTime: 30 * 1000,
  });
}

/**
 * 各 mutation 成功后等待组织、功能权限及当前账号刷新，组件层据 onSuccess/onError 决定提示文案
 * （仓库无 toast 系统，成功/失败反馈由调用组件渲染，与 useBatchDeleteAssets 同源约定）。
 */
interface MutationCallbacks<TData, TVars> {
  onSuccess?: (data: TData, vars: TVars) => void;
  onError?: (error: unknown, vars: TVars) => void;
}

function useTeamInvalidate(): () => Promise<void> {
  const qc = useQueryClient();
  return () => invalidateFeatureAccess(qc);
}

export function useCreatePrimary(
  cb: MutationCallbacks<{ id: string; name: string }, string> = {},
) {
  const invalidate = useTeamInvalidate();
  return useMutation({
    mutationFn: (name: string) => createPrimary(name),
    onSuccess: async (data, name) => {
      await invalidate();
      cb.onSuccess?.(data, name);
    },
    onError: (error, name) => cb.onError?.(error, name),
  });
}

export function useDeletePrimary(cb: MutationCallbacks<void, string> = {}) {
  const invalidate = useTeamInvalidate();
  return useMutation({
    mutationFn: (id: string) => deletePrimary(id),
    onSuccess: async (_data, id) => {
      await invalidate();
      cb.onSuccess?.(undefined, id);
    },
    onError: (error, id) => cb.onError?.(error, id),
  });
}

interface RenamePrimaryVars {
  id: string;
  name: string;
}

export function useRenamePrimary(
  cb: MutationCallbacks<{ id: string; name: string }, RenamePrimaryVars> = {},
) {
  const invalidate = useTeamInvalidate();
  return useMutation({
    mutationFn: ({ id, name }: RenamePrimaryVars) => renamePrimary(id, name),
    onSuccess: async (data, vars) => {
      await invalidate();
      cb.onSuccess?.(data, vars);
    },
    onError: (error, vars) => cb.onError?.(error, vars),
  });
}

interface CreateSecondaryVars {
  primaryId: string;
  name: string;
}

export function useCreateSecondary(
  cb: MutationCallbacks<{ id: string; name: string }, CreateSecondaryVars> = {},
) {
  const invalidate = useTeamInvalidate();
  return useMutation({
    mutationFn: ({ primaryId, name }: CreateSecondaryVars) => createSecondary(primaryId, name),
    onSuccess: async (data, vars) => {
      await invalidate();
      cb.onSuccess?.(data, vars);
    },
    onError: (error, vars) => cb.onError?.(error, vars),
  });
}

export function useDeleteSecondary(cb: MutationCallbacks<void, string> = {}) {
  const invalidate = useTeamInvalidate();
  return useMutation({
    mutationFn: (id: string) => deleteSecondary(id),
    onSuccess: async (_data, id) => {
      await invalidate();
      cb.onSuccess?.(undefined, id);
    },
    onError: (error, id) => cb.onError?.(error, id),
  });
}

interface RenameSecondaryVars {
  id: string;
  name: string;
}

export function useRenameSecondary(
  cb: MutationCallbacks<
    { id: string; name: string; primary_team_id: string },
    RenameSecondaryVars
  > = {},
) {
  const invalidate = useTeamInvalidate();
  return useMutation({
    mutationFn: ({ id, name }: RenameSecondaryVars) => renameSecondary(id, name),
    onSuccess: async (data, vars) => {
      await invalidate();
      cb.onSuccess?.(data, vars);
    },
    onError: (error, vars) => cb.onError?.(error, vars),
  });
}

interface BulkAddVars {
  secondaryId: string;
  userIds: string[];
}

export function useBulkAddMembers(cb: MutationCallbacks<BulkAddResult, BulkAddVars> = {}) {
  const invalidate = useTeamInvalidate();
  return useMutation({
    mutationFn: ({ secondaryId, userIds }: BulkAddVars) => bulkAddMembers(secondaryId, userIds),
    onSuccess: async (data, vars) => {
      await invalidate();
      cb.onSuccess?.(data, vars);
    },
    onError: (error, vars) => cb.onError?.(error, vars),
  });
}

export function useRemoveMember(cb: MutationCallbacks<void, string> = {}) {
  const invalidate = useTeamInvalidate();
  return useMutation({
    mutationFn: (userId: string) => removeMember(userId),
    onSuccess: async (_data, userId) => {
      await invalidate();
      cb.onSuccess?.(undefined, userId);
    },
    onError: (error, userId) => cb.onError?.(error, userId),
  });
}
