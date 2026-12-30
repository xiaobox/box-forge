import { Shield, ShieldCheck, User, type LucideIcon } from "lucide-react";
import type { BadgeVariant } from "../../../shared/components/forge";
import type { UserRole } from "../../../lib/types";

export const ROLE_LABEL: Record<UserRole, string> = {
  system_admin: "系统管理员",
  team_admin: "团队管理员",
  member: "成员",
};

/**
 * 角色 → Badge 语义变体。走 Badge 内置 variant（不再用 className 叠 bg/text/border，
 * 否则会和 variant=neutral 的默认类冲突——cx 无 tailwind-merge，中性灰会盖掉角色色，
 * 让系统管理员看起来和成员一样）。system_admin 强调(forge/ember) / team_admin(spark) / member 中性。
 */
export const ROLE_BADGE_VARIANT: Record<UserRole, BadgeVariant> = {
  system_admin: "forge",
  team_admin: "spark",
  member: "neutral",
};

/** 角色图标：颜色之外再加形状编码，三档一眼可辨（也利于色弱场景）。 */
export const ROLE_ICON: Record<UserRole, LucideIcon> = {
  system_admin: ShieldCheck,
  team_admin: Shield,
  member: User,
};
