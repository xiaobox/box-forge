import { LayoutDashboard } from "lucide-react";
import { Outlet } from "react-router-dom";
import { SideNavLayout } from "../../shared/components/forge";
import { useAuthStore } from "../auth/store";
import { AdminStatsChips } from "./AdminStatsChips";
import { ADMIN_NAV, adminNavVisible } from "./adminNav";
import { useAdminStats } from "./useAdminStats";

/**
 * 管理中心父布局。桌面：左 nav(w-52) + 内容卡片；移动：顶部横向 tab。
 * 导航按 adminNavVisible 的角色范围过滤，功能管理不受平台开放状态限制。
 */
export function AdminShell() {
  const user = useAuthStore((s) => s.user);
  const role = user?.role;
  const items = ADMIN_NAV.filter((item) => adminNavVisible(item, user));
  const isSystemAdmin = role === "system_admin";
  const stats = useAdminStats(isSystemAdmin);

  return (
    <SideNavLayout
      eyebrow="· admin"
      title="管理中心"
      icon={<LayoutDashboard size={18} strokeWidth={1.75} />}
      navAriaLabel="管理中心导航"
      items={items}
      actions={
        isSystemAdmin ? (
          <AdminStatsChips
            stats={stats.data}
            isLoading={stats.isLoading}
            isError={stats.isError}
          />
        ) : undefined
      }
    >
      <Outlet />
    </SideNavLayout>
  );
}
