import { apiJson } from "../../../lib/api";
import type { FeatureAccessFilters, FeatureAccessPageOut, FeatureAccessRow, FeatureCatalogOut, SetFeatureAccessVariables, TeamFeatureAccessOut, UserFeatureAccessOut } from "./types";
const base = "/api/v1/admin";
const part = encodeURIComponent;
export const getFeatures = () => apiJson<FeatureCatalogOut>(`${base}/features`);
export function getFeatureAccessList(featureKey: string, filters: FeatureAccessFilters, cursor?: string | null) {
  const params = new URLSearchParams({ subject_type: filters.subject_type, q: filters.q ?? "", grant: filters.grant ?? "all", limit: String(filters.limit ?? 30) });
  if (cursor) params.set("cursor", cursor);
  return apiJson<FeatureAccessPageOut>(`${base}/features/${part(featureKey)}/access?${params}`);
}
export const getUserFeatureAccess = (id: string) => apiJson<UserFeatureAccessOut>(`${base}/feature-access/users/${part(id)}`);
export const getTeamFeatureAccess = (id: string) => apiJson<TeamFeatureAccessOut>(`${base}/feature-access/secondary-teams/${part(id)}`);
export const setFeatureAccess = (vars: SetFeatureAccessVariables) => apiJson<FeatureAccessRow>(
  `${base}/features/${part(vars.featureKey)}/access/${vars.subjectType === "user" ? "users" : "secondary-teams"}/${part(vars.subjectId)}`,
  { method: "PUT", body: JSON.stringify({ enabled: vars.enabled }) },
);
