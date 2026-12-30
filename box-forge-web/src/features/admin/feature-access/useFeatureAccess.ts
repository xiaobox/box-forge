import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { captureAuthIdentity, isCurrentAuthIdentity, useAuthStore } from "../../auth/store";
import { authMeKey, fetchCurrentUser } from "../../auth/useCurrentUserSync";
import { getFeatureAccessList, getFeatures, getTeamFeatureAccess, getUserFeatureAccess, setFeatureAccess } from "./api";
import { invalidateFeatureAccess, setConfirmedFeatureAccess } from "./cache";
import { featureAccessKeys, getFeatureAccessViewer } from "./queryKeys";
import type { FeatureAccessFilters, SetFeatureAccessVariables } from "./types";

function useViewer() {
  const user = useAuthStore(s => s.user);
  const token = useAuthStore(s => s.token);
  const sessionVersion = useAuthStore(s => s.sessionVersion);
  const viewer = { viewerId: user?.id ?? null, role: user?.role ?? null,
    managedPrimaryTeam: user?.managed_primary_team_id ?? null, sessionVersion };
  const identity = { token, userId: viewer.viewerId, sessionVersion };
  return { viewer, enabled: !!token && !!user, guard: <T,>(request: () => Promise<T>) => {
    if (!isCurrentAuthIdentity(identity)) return Promise.reject(new Error("登录状态已变化，请重新读取"));
    return request();
  } };
}
export function useFeatures() {
  const { viewer, enabled, guard } = useViewer();
  return useQuery({ queryKey: featureAccessKeys.catalog(viewer), queryFn: () => guard(getFeatures), enabled });
}
export function useFeatureAccessList(featureKey: string, filters: FeatureAccessFilters) {
  const { viewer, enabled, guard } = useViewer();
  return useInfiniteQuery({ queryKey: featureAccessKeys.list(viewer, featureKey, filters),
    queryFn: ({ pageParam }) => guard(() => getFeatureAccessList(featureKey, filters, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: page => page.next_cursor ?? undefined,
    enabled: enabled && !!featureKey });
}
export function useUserFeatureAccess(userId: string | null) {
  const { viewer, enabled, guard } = useViewer();
  return useQuery({ queryKey: featureAccessKeys.user(viewer, userId), queryFn: () => guard(() => getUserFeatureAccess(userId!)), enabled: enabled && !!userId });
}
export function useTeamFeatureAccess(teamId: string | null) {
  const { viewer, enabled, guard } = useViewer();
  return useQuery({ queryKey: featureAccessKeys.team(viewer, teamId), queryFn: () => guard(() => getTeamFeatureAccess(teamId!)), enabled: enabled && !!teamId });
}

/** 每行独立 mutation；目标始终来自 vars，不读取当前选择器。 */
export function useSetFeatureAccess() {
  const client = useQueryClient();
  const sessionVersion = useAuthStore(s => s.sessionVersion);
  const userId = useAuthStore(s => s.user?.id ?? null);
  const [requestSession, setRequestSession] = useState<{ sessionVersion: number; userId: string | null } | null>(null);
  const [retryState, setRetryState] = useState<{ result: unknown; error: unknown; pending: boolean } | null>(null);
  const mutation = useMutation({
    mutationFn: async (vars: SetFeatureAccessVariables) => {
      const identity = captureAuthIdentity();
      const viewer = getFeatureAccessViewer();
      if (!isCurrentAuthIdentity(identity)) throw new Error("请先登录");
      setRequestSession({ sessionVersion: identity.sessionVersion, userId: identity.userId });
      const row = await setFeatureAccess(vars);
      setConfirmedFeatureAccess(client, viewer, row);
      // me 单独 await；避免一次提交被后台 refetch 与主动刷新重复读取。
      await invalidateFeatureAccess(client, { refetch: isCurrentAuthIdentity(identity), refreshMe: false });
      const refresh = async () => {
        if (!isCurrentAuthIdentity(identity)) return;
        // 已存在的 /me 请求可能早于保存，必须先取消，再读本次提交后的结果。
        await client.cancelQueries({ queryKey: authMeKey(identity), exact: true });
        if (!isCurrentAuthIdentity(identity)) return;
        await client.fetchQuery({ queryKey: authMeKey(identity), queryFn: ({ signal }) => fetchCurrentUser(identity, signal), staleTime: 0, retry: false });
      };
      let refreshError: unknown = null;
      try { await refresh(); } catch (error) { refreshError = error; }
      // 保存已提交，即使刷新失败也不能进入 mutation 的保存失败分支。
      return { row, refreshError, refresh };
    },
  });
  const sameSession = requestSession?.sessionVersion === sessionVersion && requestSession?.userId === userId;
  const result = sameSession ? mutation.data : undefined;
  const refreshError = retryState && retryState.result === result ? retryState.error : result?.refreshError;
  return {
    ...mutation,
    variables: sameSession ? mutation.variables : undefined,
    error: sameSession ? mutation.error : null,
    status: sameSession ? mutation.status : "idle" as const,
    isPending: sameSession && mutation.isPending,
    isSuccess: sameSession && mutation.isSuccess,
    isError: sameSession && mutation.isError,
    isIdle: !sameSession || mutation.isIdle,
    data: result ? { row: result.row, refreshError } : undefined,
    isRefreshing: !!retryState && retryState.result === result && retryState.pending,
    retryRefresh: async () => {
      if (!result) return;
      setRetryState({ result, error: refreshError, pending: true });
      try { await result.refresh(); setRetryState({ result, error: null, pending: false }); }
      catch (error) { setRetryState({ result, error, pending: false }); }
    },
  };
}
