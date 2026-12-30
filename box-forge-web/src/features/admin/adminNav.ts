import {
  BarChart3,
  Building2,
  FolderKanban,
  PanelsTopLeft,
  ShieldCheck,
  Users,
} from "lucide-react";
import { createElement, type ReactNode } from "react";
import { hasMinRole, type Role } from "../auth/roles";
import type { User } from "../auth/store";

export type AdminNavItem = {
  to: string;
  label: string;
  description: string;
  icon: ReactNode;
  minRole: Role;
  /** 额外要求（第 4 批 4b）：canvas_admin = 画布总开关开着且是团队管理员 / 系统管理员。 */
  requires?: "canvas_admin";
};

// 模块清单取自 batch-feature-roadmap §2（F4-F8）。「团队管理」(F6)、「使用统计」(F8)
// 与「模型权限」(F7，ADR-9 修订，对齐 PRD MOD-01) 已下放 team_admin；项目/用户管理仍
// system_admin——准入门 canAccessAdmin 从本表派生。
export const ADMIN_NAV: AdminNavItem[] = [
  { to: "/admin/projects",     label: "项目管理", description: "项目标签与启禁用",   icon: createElement(FolderKanban, { size: 16, strokeWidth: 1.75 }), minRole: "system_admin" },
  { to: "/admin/users",        label: "用户管理", description: "成员角色与团队归属", icon: createElement(Users,        { size: 16, strokeWidth: 1.75 }), minRole: "system_admin" },
  { to: "/admin/teams",        label: "团队管理", description: "一级 / 二级团队",     icon: createElement(Building2,    { size: 16, strokeWidth: 1.75 }), minRole: "team_admin" },
  { to: "/admin/model-policy", label: "模型权限", description: "团队模型可见范围",   icon: createElement(ShieldCheck,  { size: 16, strokeWidth: 1.75 }), minRole: "team_admin" },
  { to: "/admin/usage",        label: "使用统计", description: "按项目 / 团队 / 个人", icon: createElement(BarChart3,    { size: 16, strokeWidth: 1.75 }), minRole: "team_admin" },
  {
    to: "/admin/features",
    label: "功能管理",
    description: "功能开放与资源管理",
    icon: createElement(PanelsTopLeft, { size: 16, strokeWidth: 1.75 }),
    minRole: "team_admin",
  },
];

/** 能看到至少一个模块即可进入管理中心。从 ADMIN_NAV 派生，与侧栏过滤同源。 */
export function canAccessAdmin(role: Role | undefined): boolean {
  return ADMIN_NAV.some((item) => !item.requires && hasMinRole(role, item.minRole));
}

/**
 * 进入 /admin 时该角色的落地模块路径——取 ADMIN_NAV 中第一个可访问项（与侧栏同源）。
 * 不能写死到 /admin/projects：项目管理是 system_admin 专属，team_admin 落上去会 403。
 * 无任何可访问模块时返回 null（正常已被 AdminRoute 的 canAccessAdmin 挡在门外）。
 */
export function firstAccessibleAdminPath(role: Role | undefined): string | null {
  return ADMIN_NAV.find((item) => !item.requires && hasMinRole(role, item.minRole))?.to ?? null;
}

/** 导航里显示不显示这一项：角色够、且额外要求满足。 */
export function adminNavVisible(
  item: AdminNavItem,
  user: Pick<User, "role" | "canvas_admin"> | null | undefined,
): boolean {
  if (!hasMinRole(user?.role, item.minRole)) return false;
  return item.requires !== "canvas_admin" || user?.canvas_admin === true;
}
