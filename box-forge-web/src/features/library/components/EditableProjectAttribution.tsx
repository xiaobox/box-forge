import { useState } from "react";
import {
  ProjectIcon,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  type AttributionProject,
  type AttributionTeam,
} from "../../../shared/components/forge";
import { useProjectContext } from "../../shared/project-context/useProjectContext";
import { useCorrectProject } from "../hooks/useCorrectProject";

interface Props {
  /** 关联的锻造任务 id；改项目按 generation 级别级联其全部产出。 */
  generationId: string;
  /** 当前归属项目（必存在——项目必选 + 默认项目兜底）。 */
  project: AttributionProject;
  /** 归属团队（可缺省）；只读，与 ProjectAttribution 一致。 */
  team?: AttributionTeam | null;
}

/**
 * 可编辑版归属块：项目行是下拉选择器，选中即把这次锻造的全部作品改归到目标项目；
 * 团队行只读。视觉对齐只读的 ProjectAttribution（前导列等宽 w-5 对齐）。
 * 仅作品 owner（AssetPreviewModal isMine）渲染本组件，他人作品走只读版。
 */
export function EditableProjectAttribution({ generationId, project, team }: Props) {
  const { projects } = useProjectContext();
  const correct = useCorrectProject();
  const [currentId, setCurrentId] = useState<string | null>(project.id ?? null);

  const selected = projects.find((p) => p.id === currentId);
  const displayName = selected?.name ?? project.name;
  const displayColor = selected?.color ?? project.color;
  const displayIcon = selected?.icon_url ?? project.iconUrl ?? null;

  function onSelect(nextId: string) {
    if (nextId === currentId) return;
    const prev = currentId;
    setCurrentId(nextId); // 乐观更新：立即显示新项目名
    correct.mutate(
      { generationId, projectId: nextId },
      { onError: () => setCurrentId(prev) }, // 失败回滚
    );
  }

  return (
    <div className="mt-4 shrink-0 space-y-1" data-testid="lightbox-attribution">
      <p className="text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
        归属
      </p>
      <div className="flex flex-col gap-1 text-sm text-fg">
        <Select value={currentId ?? undefined} onValueChange={onSelect}>
          <SelectTrigger
            aria-label="更改归属项目"
            title="更改这次锻造作品的归属项目"
          >
            <span className="flex min-w-0 items-center gap-2">
              <ProjectIcon
                name={displayName}
                color={displayColor}
                iconUrl={displayIcon}
                size="sm"
                decorative
              />
              <span className="truncate">{displayName}</span>
            </span>
          </SelectTrigger>
          <SelectContent className="max-h-[280px] rounded-md bg-surface-1 shadow-elev-2">
            {projects.map((p) => (
              <SelectItem key={p.id} value={p.id} className="py-1.5">
                <span className="flex min-w-0 items-center gap-2">
                  <ProjectIcon
                    name={p.name}
                    color={p.color}
                    iconUrl={p.icon_url}
                    size="sm"
                    decorative
                  />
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
        {team && (
          <span className="flex items-center gap-2 text-fg-muted">
            <span data-attr-lead className="flex w-5 shrink-0 justify-center">
              {team.color && (
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: team.color }}
                  aria-hidden
                />
              )}
            </span>
            <span className="truncate">{team.name}</span>
          </span>
        )}
      </div>
    </div>
  );
}
