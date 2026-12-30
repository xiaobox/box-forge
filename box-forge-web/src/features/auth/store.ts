import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { FeatureAccessMap } from "../../lib/types";
import type { Role } from "./roles";

const storage = {
  getItem: (name: string) => {
    const raw = window.localStorage.getItem(name);
    return raw ? JSON.parse(raw) : null;
  },
  setItem: (name: string, value: unknown) => {
    window.localStorage.setItem(name, JSON.stringify(value));
  },
  removeItem: (name: string) => {
    window.localStorage.removeItem(name);
  },
};

export type User = {
  id: string;
  feishu_open_id: string;
  name: string;
  email: string | null;
  avatar_url: string | null;
  role: Role;
  status: string;
  last_login_at: string | null;
  primary_team_id: string | null;
  secondary_team_id: string | null;
  managed_primary_team_id: string | null;
  primary_team_name: string | null;
  secondary_team_name: string | null;
  /** 画布入口是否对该用户开放（后端 /auth/me 计算；旧的本地登录态里可能缺省）。 */
  canvas_enabled?: boolean;
  /** 管理中心「画布模版」与管理员只读查看的入口（总开关开着且是团队管理员 / 系统管理员；后端 /auth/me 计算，旧的本地登录态里可能缺省）。 */
  canvas_admin?: boolean;
  feature_access?: FeatureAccessMap;
};

type AuthState = {
  /** 本地会话代数；相同 JWT 重新登录也属于新会话，不持久化。 */
  sessionVersion: number;
  token: string | null;
  user: User | null;
  setSession: (token: string, user: User) => void;
  setUser: (user: User) => void;
  clear: () => void;
};

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      sessionVersion: 0,
      token: null,
      user: null,
      setSession: (token, user) => set((state) => ({ token, user, sessionVersion: state.sessionVersion + 1 })),
      setUser: (user) => set({ user }),
      clear: () => set((state) => ({ token: null, user: null, sessionVersion: state.sessionVersion + 1 })),
    }),
    {
      name: "box-forge-auth",
      storage,
      partialize: ({ token, user }) => ({ token, user }),
    },
  ),
);

export interface AuthRequestIdentity {
  token: string | null;
  userId: string | null;
  sessionVersion: number;
}

export function captureAuthIdentity(): AuthRequestIdentity {
  const state = useAuthStore.getState();
  return { token: state.token, userId: state.user?.id ?? null, sessionVersion: state.sessionVersion };
}

export function isCurrentAuthIdentity(identity: AuthRequestIdentity): boolean {
  const current = captureAuthIdentity();
  return !!identity.token && !!identity.userId && current.token === identity.token &&
    current.userId === identity.userId && current.sessionVersion === identity.sessionVersion;
}

export function syncAuthUser(identity: AuthRequestIdentity, user: User): void {
  if (isCurrentAuthIdentity(identity) && user.id === identity.userId) {
    useAuthStore.getState().setUser(user);
  }
}
