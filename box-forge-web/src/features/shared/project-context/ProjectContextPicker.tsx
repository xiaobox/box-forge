import { FolderOpen, Users } from "lucide-react";
import {
  ProjectIcon,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "../../../shared/components/forge";
import { useAuthStore } from "../../auth/store";
import { useProjectContext } from "./useProjectContext";

interface Props {
  value: string | null;
  onChange: (id: string | null) => void;
}

function TeamBadge() {
  const user = useAuthStore((s) => s.user);
  const primaryTeam = user?.primary_team_name ?? null;
  const secondaryTeam = user?.secondary_team_name ?? null;
  const teamLabel =
    primaryTeam && secondaryTeam
      ? `${primaryTeam} · ${secondaryTeam}`
      : secondaryTeam ?? primaryTeam;

  if (!teamLabel) {
    return (
      <span
        className="inline-flex items-center gap-1 text-2xs text-fg-subtle"
        title="作品暂不计入团队统计，可联系管理员加入团队"
      >
        <Users size={11} strokeWidth={1.75} />
        未分配团队
      </span>
    );
  }
  return (
    <span
      className="inline-flex min-w-0 max-w-[60%] items-center gap-1 text-2xs text-fg-muted"
      title={`这次作品会归属到${teamLabel}`}
    >
      <Users size={11} strokeWidth={1.75} />
      <span className="truncate">{teamLabel}</span>
    </span>
  );
}

export function ProjectContextPicker({ value, onChange }: Props) {
  const { projects } = useProjectContext();
  const selectedProject = projects.find((p) => p.id === value) ?? null;

  return (
    <section>
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-subtle">
          <FolderOpen size={12} strokeWidth={1.75} />
          项目
        </span>
        <TeamBadge />
      </div>
      <div className="mt-3">
        <Select
          value={value ?? undefined}
          onValueChange={(v) => onChange(v)}
        >
          <SelectTrigger
            className="flex h-10 w-full items-center justify-between gap-2 rounded-md border border-transparent bg-surface-2 px-3 text-sm text-fg outline-none focus-visible:border-ember-500/40 focus-visible:bg-surface-3 data-[state=open]:bg-surface-3"
            aria-label="选择项目"
          >
            {selectedProject ? (
              <span className="flex min-w-0 items-center gap-2">
                <ProjectIcon
                  name={selectedProject.name}
                  color={selectedProject.color}
                  iconUrl={selectedProject.icon_url}
                  decorative
                />
                <span className="truncate">{selectedProject.name}</span>
              </span>
            ) : (
              "选择项目"
            )}
          </SelectTrigger>
          <SelectContent className="max-h-[280px] rounded-md bg-surface-1 shadow-elev-2">
            {projects.map((p) => (
              <SelectItem key={p.id} value={p.id} className="py-1.5">
                <span className="flex min-w-0 items-center gap-2">
                  <ProjectIcon name={p.name} color={p.color} iconUrl={p.icon_url} decorative />
                  <span className="truncate">{p.name}</span>
                  {p.is_default && (
                    <span className="ml-1 shrink-0 rounded bg-surface-3 px-1 text-2xs text-fg-subtle">
                      默认
                    </span>
                  )}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </section>
  );
}
