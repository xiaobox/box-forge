import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { QUERY_KEYS } from "../../../lib/queryKeys";
import { ADMIN_USERS_QUERY_KEY } from "../users/queryKeys";
import { ADMIN_TEAMS_QUERY_KEY } from "../teams/queryKeys";
import { featureAccessKeys } from "./queryKeys";
import type { FeatureAccessViewer } from "./queryKeys";
import type {
  FeatureAccessPageOut,
  FeatureAccessRow,
  TeamFeatureAccessOut,
  UserFeatureAccessOut,
} from "./types";

const accessPrefixes = [
  QUERY_KEYS.adminFeatures.key,
  QUERY_KEYS.featureAccessList.key,
  QUERY_KEYS.userFeatureAccess.key,
  QUERY_KEYS.teamFeatureAccess.key,
  ADMIN_USERS_QUERY_KEY,
  ADMIN_TEAMS_QUERY_KEY,
  QUERY_KEYS.authMe.key,
];

/** 仅刷新授权与组织投影；模版编辑器的本地草稿不在失效集合内。 */
export async function invalidateFeatureAccess(
  client: QueryClient,
  options: { refetch?: boolean; refreshMe?: boolean } = {},
): Promise<void> {
  await Promise.all(accessPrefixes.map(queryKey => client.invalidateQueries({
    queryKey,
    refetchType: options.refetch === false ||
      (queryKey === QUERY_KEYS.authMe.key && options.refreshMe === false) ? "none" : "active",
  })));
}

export function setConfirmedFeatureAccess(
  client: QueryClient,
  viewer: FeatureAccessViewer,
  row: FeatureAccessRow,
): void {
  if (row.subject_type === "user") {
    client.setQueryData<UserFeatureAccessOut>(
      featureAccessKeys.user(viewer, row.subject.id),
      previous => previous && ({
        subject: row.subject,
        items: previous.items.map(item => item.feature_key === row.access.feature_key ? row.access : item),
      }),
    );
  } else {
    client.setQueryData<TeamFeatureAccessOut>(
      featureAccessKeys.team(viewer, row.subject.id),
      previous => previous && ({
        subject: row.subject,
        items: previous.items.map(item => item.feature_key === row.access.feature_key ? row.access : item),
      }),
    );
  }
  client.setQueriesData<InfiniteData<FeatureAccessPageOut>>(
    { queryKey: [...QUERY_KEYS.featureAccessList.key, viewer, row.access.feature_key] },
    previous => previous && ({
      ...previous,
      pages: previous.pages.map(page => ({
        ...page,
        items: page.items.map(item =>
          item.subject_type === row.subject_type && item.subject.id === row.subject.id ? row : item),
      })),
    }),
  );
}
