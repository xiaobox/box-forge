import type { FeatureSource } from "./types";

function featureSourceText(source: FeatureSource): string {
  switch (source.code) {
    case "open_to_all": return "全员开放";
    case "system_admin": return "系统管理员";
    case "direct_user": return "个人授权";
    case "secondary_team": return source.subject_name ?? "所属团队";
    case "managed_primary_team": return source.subject_name ?? "管辖团队";
  }
}
export function FeatureAccessSources({ sources }: { sources: FeatureSource[] }) {
  if (!sources.length) return null;
  return <span className="break-words text-xs leading-relaxed text-fg-muted">{sources.map(featureSourceText).join("；")}</span>;
}
