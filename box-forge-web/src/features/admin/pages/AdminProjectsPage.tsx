import { useState } from "react";
import { ApiError } from "../../../lib/api";
import type { Project } from "../../../lib/types";
import { useProjectMutations, useProjects } from "../projects/useProjects";
import { ProjectsToolbar } from "../projects/ProjectsToolbar";
import { ProjectsGrid } from "../projects/ProjectsGrid";
import {
  ProjectFormDialog,
  type ProjectFormValues,
} from "../projects/ProjectFormDialog";
import { DeleteProjectDialog } from "../projects/DeleteProjectDialog";

type StatusFilter = "all" | "active" | "disabled";

export function AdminProjectsPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Project | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [deleteError, setDeleteError] = useState<string | undefined>(undefined);

  const { data, isLoading, isError, refetch } = useProjects({ search, status });
  const { create, update, remove } = useProjectMutations();

  function handleCreate(values: ProjectFormValues) {
    setFormError(undefined);
    create.mutate(
      {
        name: values.name,
        color: values.color,
        icon_storage_key: values.icon_storage_key ?? null,
      },
      {
        onSuccess: () => setCreateOpen(false),
        onError: (err) =>
          setFormError(
            err instanceof ApiError && err.status === 409
              ? "已有同名项目，请换一个名称。"
              : "创建失败，请稍后再试。",
          ),
      },
    );
  }

  function handleEdit(values: ProjectFormValues) {
    if (!editTarget) return;
    setFormError(undefined);
    update.mutate(
      {
        id: editTarget.id,
        payload: {
          name: values.name,
          color: values.color,
          status: values.status,
          icon_storage_key: values.icon_storage_key,
        },
      },
      {
        onSuccess: () => setEditTarget(null),
        onError: (err) =>
          setFormError(
            err instanceof ApiError && err.status === 409
              ? "已有同名项目，请换一个名称。"
              : "保存失败，请稍后再试。",
          ),
      },
    );
  }

  function handleDisable() {
    if (!deleteTarget) return;
    setDeleteError(undefined);
    update.mutate(
      { id: deleteTarget.id, payload: { status: "disabled" } },
      {
        onSuccess: () => setDeleteTarget(null),
        onError: () => setDeleteError("停用失败，请稍后再试。"),
      },
    );
  }

  function handleDelete() {
    if (!deleteTarget) return;
    setDeleteError(undefined);
    remove.mutate(deleteTarget.id, {
      onSuccess: () => setDeleteTarget(null),
      onError: (err) =>
        setDeleteError(
          err instanceof ApiError && err.status === 409
            ? "该项目已被作品引用，无法删除，请改为停用。"
            : "删除失败，请稍后再试。",
        ),
    });
  }

  return (
    <section>
      <div className="mb-6">
        <h2 className="font-display text-xl font-bold tracking-tight text-fg">项目管理</h2>
        <p className="mt-1 text-sm text-fg-muted">维护作品归类用的项目标签字典。</p>
      </div>

      <ProjectsToolbar
        search={search}
        onSearchChange={setSearch}
        status={status}
        onStatusChange={setStatus}
        onCreate={() => {
          setFormError(undefined);
          setCreateOpen(true);
        }}
      />

      <div className="mt-6">
        <ProjectsGrid
          projects={data}
          isLoading={isLoading}
          isError={isError}
          onRetry={() => void refetch()}
          onEdit={(p) => {
            setFormError(undefined);
            setEditTarget(p);
          }}
          onDelete={(p) => {
            setDeleteError(undefined);
            setDeleteTarget(p);
          }}
        />
      </div>

      <ProjectFormDialog
        open={createOpen}
        mode="create"
        errorMessage={formError}
        isPending={create.isPending}
        onOpenChange={(o) => {
          setCreateOpen(o);
          if (!o) setFormError(undefined);
        }}
        onSubmit={handleCreate}
      />

      {editTarget && (
        <ProjectFormDialog
          open
          mode="edit"
          initial={{
            name: editTarget.name,
            color: editTarget.color,
            status: editTarget.status,
            icon_storage_key: undefined,
            icon_url: editTarget.icon_url,
            is_default: editTarget.is_default,
          }}
          errorMessage={formError}
          isPending={update.isPending}
          onOpenChange={(o) => {
            if (!o) {
              setEditTarget(null);
              setFormError(undefined);
            }
          }}
          onSubmit={handleEdit}
        />
      )}

      {deleteTarget && (
        <DeleteProjectDialog
          open
          projectName={deleteTarget.name}
          usageCount={deleteTarget.usage_count}
          isPending={update.isPending || remove.isPending}
          errorMessage={deleteError}
          onOpenChange={(o) => {
            if (!o) {
              setDeleteTarget(null);
              setDeleteError(undefined);
            }
          }}
          onDisable={handleDisable}
          onDelete={handleDelete}
        />
      )}
    </section>
  );
}
