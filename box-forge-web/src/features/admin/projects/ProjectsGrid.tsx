import { FolderOpen } from "lucide-react";
import { Button, EmptyState, Skeleton } from "../../../shared/components/forge";
import type { Project } from "../../../lib/types";
import { ProjectCard } from "./ProjectCard";

interface Props {
  projects: Project[] | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onEdit: (project: Project) => void;
  onDelete: (project: Project) => void;
}

function GridLoading() {
  return (
    <div data-testid="projects-loading" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <Skeleton
          key={i}
          className="h-[72px] rounded-lg"
          style={{ animationDelay: `${i * 0.12}s` }}
        />
      ))}
    </div>
  );
}

export function ProjectsGrid({
  projects,
  isLoading,
  isError,
  onRetry,
  onEdit,
  onDelete,
}: Props) {
  if (isLoading) return <GridLoading />;

  if (isError) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-error/25 bg-error/[0.07] px-4 py-10 text-center">
        <p className="text-sm text-error">加载失败，请重试。</p>
        <Button
          type="button"
          onClick={onRetry}
          variant="ghost"
          size="sm"
        >
          重新加载
        </Button>
      </div>
    );
  }

  if (!projects || projects.length === 0) {
    return (
      <EmptyState
        icon={<FolderOpen size={28} strokeWidth={1.5} />}
        title="还没有项目"
        description="新建第一个项目，给作品分类归档。"
      />
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {projects.map((p) => (
        <ProjectCard key={p.id} project={p} onEdit={onEdit} onDelete={onDelete} />
      ))}
    </div>
  );
}
