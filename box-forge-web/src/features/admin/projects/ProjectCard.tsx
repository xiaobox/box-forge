import { Pencil, Trash2 } from "lucide-react";
import { Badge, IconButton, ProjectIcon } from "../../../shared/components/forge";
import type { Project } from "../../../lib/types";

interface Props {
  project: Project;
  onEdit: (project: Project) => void;
  onDelete: (project: Project) => void;
}

export function ProjectCard({ project, onEdit, onDelete }: Props) {
  const disabled = project.status === "disabled";

  return (
    <div
      className={
        "group relative flex items-center gap-3.5 rounded-lg border border-border bg-surface-2/40 px-4 py-3.5 transition-colors duration-instant hover:border-border-strong hover:bg-surface-2 dark:bg-surface " +
        (disabled ? "opacity-70" : "")
      }
    >
      <ProjectIcon name={project.name} color={project.color} iconUrl={project.icon_url} size="md" />

      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-fg" title={project.name}>
          {project.name}
        </p>
        <p className="mt-0.5 text-xs text-fg-muted tabular-nums">
          {project.usage_count} 个作品
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {project.is_default && (
          <Badge role="status" variant="neutral">
            默认
          </Badge>
        )}
        <Badge role="status" variant={disabled ? "neutral" : "success"}>
          {disabled ? "已停用" : "启用中"}
        </Badge>
      </div>

      <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1 rounded-lg bg-surface-3 px-1 opacity-0 shadow-elev-1 ring-1 ring-border transition-opacity duration-instant group-hover:opacity-100 focus-within:opacity-100">
        <IconButton
          type="button"
          label={`编辑 ${project.name}`}
          onClick={() => onEdit(project)}
        >
          <Pencil size={15} strokeWidth={1.75} />
        </IconButton>
        {!project.is_default && (
          <IconButton
            type="button"
            label={`删除 ${project.name}`}
            variant="danger"
            onClick={() => onDelete(project)}
          >
            <Trash2 size={15} strokeWidth={1.75} />
          </IconButton>
        )}
      </div>
    </div>
  );
}
