import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useAuthStore } from "../../features/auth/store";
import type { Notification } from "./types";

const MAX_ITEMS = 200;

function currentOwnerId(): string | null {
  const { token, user } = useAuthStore.getState();
  return token ? (user?.id ?? null) : null;
}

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

type State = {
  ownerUserId: string | null;
  items: Notification[]; // 新 → 旧
  osEnabled: boolean;
};

type Actions = {
  push: (n: Omit<Notification, "read" | "createdAt">, ownerUserId?: string | null) => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  clear: () => void;
  setOsEnabled: (v: boolean) => void;
};

export const useNotificationStore = create<State & Actions>()(
  persist(
    (set) => ({
      ownerUserId: currentOwnerId(),
      items: [],
      osEnabled: false,
      push: (n, ownerUserId = currentOwnerId()) =>
        set((s) => {
          // SSE 回调必须携带订阅时的 owner，不能把旧账号的在途消息归给新账号。
          if (!ownerUserId || ownerUserId !== currentOwnerId() || ownerUserId !== s.ownerUserId) {
            return s;
          }
          const filtered = s.items.filter((x) => x.id !== n.id);
          const enriched: Notification = { ...n, read: false, createdAt: Date.now() };
          return { items: [enriched, ...filtered].slice(0, MAX_ITEMS) };
        }),
      markRead: (id) =>
        set((s) => ({
          items: s.items.map((x) => (x.id === id ? { ...x, read: true } : x)),
        })),
      markAllRead: () =>
        set((s) => ({ items: s.items.map((x) => ({ ...x, read: true })) })),
      clear: () => set({ items: [] }),
      setOsEnabled: (v) => set({ osEnabled: v }),
    }),
    {
      name: "box-forge.notifications.v1",
      storage,
      partialize: (s) => ({ ownerUserId: s.ownerUserId, items: s.items, osEnabled: s.osEnabled }),
      merge: (persisted, current) => {
        const saved = persisted as Partial<State> | undefined;
        const ownerUserId = currentOwnerId();
        // 旧版没有 owner 的历史无法可靠归属，必须丢弃；桌面通知偏好属于浏览器。
        return {
          ...current,
          ownerUserId,
          items: ownerUserId && saved?.ownerUserId === ownerUserId ? (saved.items ?? []) : [],
          osEnabled: saved?.osEnabled ?? current.osEnabled,
        };
      },
    },
  ),
);

// 与 AppShell 生命周期无关：退出/直接切账号时同步清理，并写回持久化存储。
// auth 不依赖 notification store，保持依赖单向。
useAuthStore.subscribe(() => {
  const ownerUserId = currentOwnerId();
  if (useNotificationStore.getState().ownerUserId !== ownerUserId) {
    useNotificationStore.setState({ ownerUserId, items: [] });
  }
});
// 将 hydration 已过滤的旧数据立即写回，避免仍在磁盘保留未知归属历史。
useNotificationStore.setState({ ownerUserId: currentOwnerId() });
