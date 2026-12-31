import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Heart, LayoutDashboard, LogOut, Menu, Settings, ShieldCheck, User as UserIcon } from "lucide-react";
import { Suspense } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { canAccessAdmin } from "../../features/admin/adminNav";
import { roleLabel } from "../../features/auth/roles";
import { useAuthStore } from "../../features/auth/store";
import { useAvailableCapabilities } from "../../features/auth/useAvailableCapabilities";
import { useCurrentUserSync } from "../../features/auth/useCurrentUserSync";
import type { ModelCapability } from "../../lib/types";
import { NotificationBell } from "../notifications/NotificationBell";
import { useNotificationStream } from "../notifications/useNotificationStream";
import { ThemeToggle } from "../theme";
import { InFlightTasksIndicator } from "./InFlightTasksIndicator";
import { RouteLoading } from "./RouteLoading";
import { VersionUpdateBanner } from "./VersionUpdateBanner";

type NavItem = { to: string; label: string; end: boolean };

// 浏览类入口（首页 / 发现）永远渲染——不 gate 浏览（spec ADR-3）。
const browseNavStart: NavItem[] = [
  { to: "/", label: "首页", end: true },
  { to: "/discover", label: "发现", end: false },
];

// 四个生成入口各对应一种能力类型；视频入口覆盖 t2v + i2v（无独立路由，spec ADR-5）。
// 仅当用户对该能力类型有可用模型时渲染（useAvailableCapabilities 来自 /models 过滤结果）。
const generationNav: Array<NavItem & { capability: ModelCapability }> = [
  { to: "/t2i", label: "图片生成", end: false, capability: "image" },
  { to: "/t2v", label: "视频生成", end: false, capability: "video" },
  { to: "/avatar", label: "数字人", end: false, capability: "digital_human" },
  { to: "/tts", label: "语音生成", end: false, capability: "audio" },
];

export function AppShell() {
  const navigate = useNavigate();
  useNotificationStream();
  useCurrentUserSync();
  const user = useAuthStore((s) => s.user);
  const clear = useAuthStore((s) => s.clear);
  const capabilities = useAvailableCapabilities();

  const toolkitNav: NavItem[] = [{ to: "/toolkit", label: "工具箱", end: false }];
  const canvasNav: NavItem[] = user?.canvas_enabled ? [{ to: "/canvas", label: "画布", end: false }] : [];

  const navItems: NavItem[] = [
    ...browseNavStart,
    ...generationNav.filter((item) => capabilities.has(item.capability)),
    ...canvasNav,
    ...toolkitNav,
  ];

  function handleLogout() {
    clear();
    navigate("/login");
  }

  const initials = user ? user.name.slice(0, 2) : "?";
  const showAdmin = canAccessAdmin(user?.role);
  const adminBadge = roleLabel(user?.role);

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="sticky top-0 z-40 h-16 bg-bg/70 shadow-header-hairline backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-[2160px] items-center justify-between gap-1 px-4 max-[350px]:px-2 sm:gap-2 sm:px-8 xl:gap-6 xl:px-12">
          <div className="flex shrink-0 items-center gap-1">
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  aria-label="打开导航"
                  className="grid size-8 place-items-center rounded-full text-fg-muted hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ember-500 md:hidden"
                >
                  <Menu size={18} aria-hidden />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="start"
                  sideOffset={8}
                  className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] w-52 overflow-y-auto rounded-lg border border-border bg-surface p-1.5 shadow-elev-3"
                >
                  {navItems.map(({ to, label, end }) => (
                    <DropdownMenu.Item key={to} asChild>
                      <NavLink
                        to={to}
                        end={end}
                        className="block rounded-md px-3 py-2.5 text-sm text-fg-muted outline-none focus:bg-surface-2 aria-[current=page]:bg-surface-3 aria-[current=page]:text-fg"
                      >
                        {label}
                      </NavLink>
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            <NavLink
              to="/"
              className="group flex shrink-0 items-center gap-2.5 text-fg transition-opacity duration-instant"
              aria-label="box-forge home"
            >
              <span className="relative inline-flex h-8 w-8 items-center justify-center">
                <img
                  src="/logo-mark.svg"
                  alt=""
                  width={32}
                  height={32}
                  className="h-8 w-8 transition-transform duration-medium ease-enter group-hover:rotate-[-6deg]"
                />
              </span>
              <span className="hidden font-display text-base font-bold tracking-tight min-[440px]:max-md:block lg:block">
                box-forge
              </span>
            </NavLink>
          </div>

          {/* Center nav */}
          <nav className="hidden min-w-0 items-center overflow-x-auto whitespace-nowrap md:flex lg:gap-1">
            {navItems.map(({ to, label, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  [
                    "relative shrink-0 rounded-md px-2 py-1.5 text-sm xl:px-3.5 transition-colors duration-instant",
                    isActive
                      ? "bg-surface-3/80 font-medium text-fg"
                      : "text-fg-muted hover:text-fg",
                  ].join(" ")
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>

          {/* Right cluster */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <ThemeToggle />

            {user && <InFlightTasksIndicator />}

            {user && <NotificationBell />}

            {user && (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    className="group flex h-9 items-center gap-2 rounded-full px-1 text-sm xl:pr-3 text-fg-muted transition-colors duration-instant hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 data-[state=open]:bg-surface-2"
                    aria-label="账户菜单"
                  >
                    {user.avatar_url ? (
                      <img
                        src={user.avatar_url}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-7 w-7 rounded-full object-cover"
                      />
                    ) : (
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-3 text-xs font-semibold text-fg font-display">
                        {initials}
                      </span>
                    )}
                    <span className="hidden max-w-[120px] truncate font-medium text-fg xl:block">
                      {user.name}
                    </span>
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={8}
                    className="z-50 min-w-[260px] overflow-hidden rounded-lg bg-surface p-1.5 shadow-elev-3"
                  >
                    <div className="flex items-center gap-3 px-2.5 py-2">
                      {user.avatar_url ? (
                        <img
                          src={user.avatar_url}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 rounded-full object-cover"
                        />
                      ) : (
                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-3 text-sm font-semibold text-fg font-display">
                          {initials}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-fg">
                          {user.name}
                        </p>
                        <p className="truncate text-xs text-fg-muted">
                          {user.email ?? "未绑定邮箱"}
                        </p>
                      </div>
                      {adminBadge && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full border border-ember-500/40 bg-ember-500/15 px-2 py-0.5 text-2xs font-medium tracking-wider text-ember-text"
                          title={adminBadge}
                        >
                          <ShieldCheck size={10} strokeWidth={2} />
                          {adminBadge}
                        </span>
                      )}
                    </div>

                    <DropdownMenu.Separator className="my-1.5 h-px bg-border" />

                    <DropdownMenu.Item
                      onSelect={() => navigate("/favorites")}
                      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-fg-muted outline-none transition-colors duration-instant hover:bg-surface-2 hover:text-fg focus:bg-surface-2 focus:text-fg"
                    >
                      <Heart size={14} strokeWidth={1.75} />
                      <span>我的收藏</span>
                    </DropdownMenu.Item>

                    <DropdownMenu.Item
                      onSelect={() => navigate("/library")}
                      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-fg-muted outline-none transition-colors duration-instant hover:bg-surface-2 hover:text-fg focus:bg-surface-2 focus:text-fg"
                    >
                      <UserIcon size={14} strokeWidth={1.75} />
                      <span>我的作品</span>
                    </DropdownMenu.Item>

                    {showAdmin && (
                      <DropdownMenu.Item
                        onSelect={() => navigate("/admin")}
                        className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-fg-muted outline-none transition-colors duration-instant hover:bg-surface-2 hover:text-fg focus:bg-surface-2 focus:text-fg"
                      >
                        <LayoutDashboard size={14} strokeWidth={1.75} />
                        <span>管理中心</span>
                      </DropdownMenu.Item>
                    )}

                    <DropdownMenu.Item
                      onSelect={() => navigate("/settings/api-tokens")}
                      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-fg-muted outline-none transition-colors duration-instant hover:bg-surface-2 hover:text-fg focus:bg-surface-2 focus:text-fg"
                    >
                      <Settings size={14} strokeWidth={1.75} />
                      <span>设置</span>
                    </DropdownMenu.Item>

                    <DropdownMenu.Separator className="my-1.5 h-px bg-border" />

                    <DropdownMenu.Item
                      onSelect={handleLogout}
                      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-fg-muted outline-none transition-colors duration-instant hover:bg-error/10 hover:text-error focus:bg-error/10 focus:text-error"
                    >
                      <LogOut size={14} strokeWidth={1.75} />
                      <span>退出工坊</span>
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )}
          </div>
        </div>
      </header>
      <VersionUpdateBanner />

      <main className="relative">
        {/* Suspense 包 Outlet 让 header/nav 在 lazy chunk 加载时不闪 */}
        <Suspense fallback={<RouteLoading />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
