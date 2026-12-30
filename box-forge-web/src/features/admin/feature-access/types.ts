export interface FeatureCatalogItem {
  key: string;
  name: string;
  description: string;
  available: boolean;
  open_to_all: boolean;
  can_manage_access: boolean;
  can_admin_content: boolean;
}
export interface FeatureCatalogOut { items: FeatureCatalogItem[] }
export interface FeatureSource {
  code: "open_to_all" | "system_admin" | "direct_user" | "secondary_team" | "managed_primary_team";
  subject_id: string | null;
  subject_name: string | null;
}
export interface FeatureUserSubject {
  id: string;
  display_name: string;
  email: string | null;
  avatar_url?: string | null;
  role: string;
  status: "active" | "disabled";
  primary_team_name: string | null;
  secondary_team_id: string | null;
  secondary_team_name: string | null;
}
export interface FeatureTeamSubject {
  id: string;
  name: string;
  primary_team_id: string;
  primary_team_name: string;
}
export interface FeatureUserAccessItem {
  feature_key: string;
  granted_directly: boolean;
  can_use: boolean;
  sources: FeatureSource[];
  blocked_reason: "account_disabled" | "feature_unavailable" | "not_granted" | null;
  can_edit: boolean;
}
export interface FeatureTeamAccessItem {
  feature_key: string;
  granted_directly: boolean;
  available: boolean;
  open_to_all: boolean;
  can_edit: boolean;
}
export interface FeatureUserAccessRow { subject_type: "user"; subject: FeatureUserSubject; access: FeatureUserAccessItem }
export interface FeatureTeamAccessRow { subject_type: "secondary_team"; subject: FeatureTeamSubject; access: FeatureTeamAccessItem }
export type FeatureAccessRow = FeatureUserAccessRow | FeatureTeamAccessRow;
export interface FeatureAccessPageOut { items: FeatureAccessRow[]; next_cursor: string | null }
export interface UserFeatureAccessOut { subject: FeatureUserSubject; items: FeatureUserAccessItem[] }
export interface TeamFeatureAccessOut { subject: FeatureTeamSubject; items: FeatureTeamAccessItem[] }
export interface FeatureSetIn { enabled: boolean }
export interface FeatureAccessFilters {
  subject_type: "user" | "secondary_team";
  q?: string;
  grant?: "all" | "granted";
  limit?: number;
}
export interface SetFeatureAccessVariables {
  featureKey: string;
  subjectType: "user" | "secondary_team";
  subjectId: string;
  enabled: boolean;
}
