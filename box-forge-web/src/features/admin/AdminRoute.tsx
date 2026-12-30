import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthStore } from "../auth/store";
import { hasMinRole, type Role } from "../auth/roles";
import { canAccessAdmin, firstAccessibleAdminPath } from "./adminNav";

export function AdminRoute() {
  const role = useAuthStore((s) => s.user?.role);
  if (!canAccessAdmin(role)) {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}

/** 进 /admin 的角色感知落地：送到该角色第一个可访问模块，而非写死的项目管理。 */
export function AdminIndexRedirect() {
  const role = useAuthStore((s) => s.user?.role);
  return <Navigate to={firstAccessibleAdminPath(role) ?? "/"} replace />;
}

/** 模块级 minRole 守卫：角色不足时弹回首个可访问模块（防直链/旧链接落到 403 页）。 */
export function RequireAdminModule({
  minRole,
  children,
}: {
  minRole: Role;
  children: ReactNode;
}) {
  const role = useAuthStore((s) => s.user?.role);
  if (!hasMinRole(role, minRole)) {
    return <Navigate to={firstAccessibleAdminPath(role) ?? "/"} replace />;
  }
  return <>{children}</>;
}

/** 「画布模版」页：画布总开关开着且是管理员（canvas_admin）才进，否则回到首个可进的模块（第 4 批 C53）。 */
export function RequireCanvasAdmin({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (user?.canvas_admin !== true) {
    return <Navigate to={firstAccessibleAdminPath(user?.role) ?? "/"} replace />;
  }
  return <>{children}</>;
}

/** 旧模版链接只替换当前历史项，保留原筛选与来源。 */
export function LegacyCanvasTemplatesRedirect() {
  const location = useLocation();
  return <Navigate to={{ pathname: "/admin/features/canvas/templates", search: location.search, hash: location.hash }} state={location.state} replace />;
}
