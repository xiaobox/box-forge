import { ProjectIcon } from "./ProjectIcon";

export interface AttributionProject {
  id?: string;
  name: string;
  color: string | null;
  iconUrl?: string | null;
}
export interface AttributionTeam {
  name: string;
  color: string | null;
}

interface Props {
  project: AttributionProject;
  team?: AttributionTeam | null;
  className?: string;
}

/**
 * 作品详情归属块：「归属」label + 项目行（图标 + 名）+ 可选团队行（色点 + 名）。
 * 项目恒存在（项目必选 + 默认项目兜底）；团队可缺省。
 * 前导列等宽（w-5）→ 项目图标与团队色点对齐，两行名字左缘对齐。
 */
export function ProjectAttribution({ project, team, className = "" }: Props) {
  return (
    <div
      className={`mt-4 shrink-0 space-y-1 ${className}`}
      data-testid="lightbox-attribution"
    >
      <p className="text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
        归属
      </p>
      <div className="flex flex-col gap-1 text-sm text-fg">
        <span className="flex items-center gap-2">
          <span data-attr-lead className="flex w-5 shrink-0 justify-center">
            <ProjectIcon
              name={project.name}
              color={project.color}
              iconUrl={project.iconUrl}
              size="sm"
              decorative
            />
          </span>
          <span className="truncate">{project.name}</span>
        </span>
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
