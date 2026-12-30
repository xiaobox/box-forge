// mirror 后端 schemas/admin_team.py（spec §4 契约）。范围真源在后端：
// can_create_primary / can_manage 标志由后端按 RBAC 逐节点下发，前端只反映、不复刻角色比较。

export interface TeamMember {
  id: string;
  name: string;
  initials: string | null;
  /** 成员表副标识区分同名成员：优先显邮箱（可读），缺失回退 feishu_open_id。 */
  email: string | null;
  feishu_open_id: string;
  role: string;
  status: "active" | "disabled";
  avatar_url: string | null;
  secondary_team_id: string | null;
}

export interface SecondaryTeamNode {
  id: string;
  name: string;
  color: string | null;
  member_count: number;
  members: TeamMember[];
  /** 兼容原始响应字段；组织 UI 的功能权限只消费通用投影。 */
  canvas_enabled?: boolean;
}

export interface PrimaryTeamNode {
  id: string;
  name: string;
  color: string | null;
  description: string | null;
  can_manage: boolean;
  member_count: number;
  secondary_teams: SecondaryTeamNode[];
}

export interface TeamTree {
  can_create_primary: boolean;
  primary_teams: PrimaryTeamNode[];
}

export interface UnassignedUser {
  id: string;
  name: string;
  initials: string | null;
  email: string | null;
  avatar_url: string | null;
}

export interface BulkAddResult {
  assigned: string[];
  skipped: string[];
}
