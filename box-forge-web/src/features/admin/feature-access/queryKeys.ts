import { QUERY_KEYS } from "../../../lib/queryKeys";
import { useAuthStore } from "../../auth/store";
import type { FeatureAccessFilters } from "./types";

export interface FeatureAccessViewer {
  viewerId: string | null;
  role: string | null;
  managedPrimaryTeam: string | null;
  sessionVersion: number;
}
export function getFeatureAccessViewer(): FeatureAccessViewer {
  const { user, sessionVersion } = useAuthStore.getState();
  return { viewerId: user?.id ?? null, role: user?.role ?? null, managedPrimaryTeam: user?.managed_primary_team_id ?? null, sessionVersion };
}
export const featureAccessKeys = {
  catalog: (viewer: FeatureAccessViewer) => [...QUERY_KEYS.adminFeatures.key, viewer] as const,
  list: (viewer: FeatureAccessViewer, featureKey: string, filters: FeatureAccessFilters) =>
    [...QUERY_KEYS.featureAccessList.key, viewer, featureKey, { subject_type: filters.subject_type, q: filters.q ?? "", grant: filters.grant ?? "all", limit: filters.limit ?? 30 }] as const,
  user: (viewer: FeatureAccessViewer, id: string | null) => [...QUERY_KEYS.userFeatureAccess.key, viewer, id] as const,
  team: (viewer: FeatureAccessViewer, id: string | null) => [...QUERY_KEYS.teamFeatureAccess.key, viewer, id] as const,
};
