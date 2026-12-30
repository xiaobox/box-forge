import { useQuery } from "@tanstack/react-query";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { getMe } from "./api";
import { isCurrentAuthIdentity, syncAuthUser, useAuthStore } from "./store";
import type { AuthRequestIdentity } from "./store";

export const authMeKey = (identity: AuthRequestIdentity) =>
  [...QUERY_KEYS.authMe.key, identity.userId, identity.sessionVersion] as const;

/** 每次请求绑定发起时的会话；缓存里的旧结果不承担更新登录态的职责。 */
export async function fetchCurrentUser(identity: AuthRequestIdentity, signal?: AbortSignal) {
  if (!isCurrentAuthIdentity(identity)) throw new Error("登录状态已变化，请重新读取");
  const user = await getMe();
  if (!signal?.aborted) syncAuthUser(identity, user);
  return user;
}

export function useCurrentUserSync(): void {
  const token = useAuthStore((s) => s.token);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const sessionVersion = useAuthStore((s) => s.sessionVersion);
  const identity = { token, userId, sessionVersion };
  useQuery({
    queryKey: authMeKey(identity),
    queryFn: ({ signal }) => fetchCurrentUser(identity, signal),
    enabled: !!token && !!userId,
    staleTime: 60_000,
    retry: false,
  });
}
