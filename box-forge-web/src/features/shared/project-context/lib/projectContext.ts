import type { AttributionProject } from "../../../../shared/components/forge";
import type { ActiveProject } from "../../../../lib/types";

export const PROJECT_CONTEXT_STORAGE_KEY = "box-forge:project-context";

/** ActiveProject → ProjectAttribution 的 project 形状（详情归属块用）。 */
export function projectToAttribution(
  p: ActiveProject | null | undefined,
): AttributionProject | null {
  if (!p) return null;
  return { id: p.id, name: p.name, color: p.color, iconUrl: p.icon_url };
}

function projectIdToAttribution(
  projects: ActiveProject[],
  projectId: string | null | undefined,
): AttributionProject | null {
  return projectToAttribution(projects.find((p) => p.id === projectId) ?? null);
}

export function generationProjectToAttribution(
  projects: ActiveProject[],
  generationProjectId: string | null | undefined,
  fallbackProjectId: string | null | undefined,
): AttributionProject | null {
  return projectIdToAttribution(projects, generationProjectId ?? fallbackProjectId);
}

export function readStoredProjectId(): string | null {
  try {
    const v = localStorage.getItem(PROJECT_CONTEXT_STORAGE_KEY);
    return v && v !== "null" ? v : null;
  } catch {
    return null;
  }
}

export function writeStoredProjectId(id: string | null): void {
  try {
    if (id) localStorage.setItem(PROJECT_CONTEXT_STORAGE_KEY, id);
    else localStorage.removeItem(PROJECT_CONTEXT_STORAGE_KEY);
  } catch {
    /* private mode / storage disabled → 静默退化 */
  }
}

/** 活跃列表里的默认项目 id（没有则 null）。 */
export function findDefaultProjectId(projects: ActiveProject[]): string | null {
  return projects.find((p) => p.is_default)?.id ?? null;
}

/**
 * 选中项目必选语义：有效选择保留；失效/未选 → 回落默认项目（项目必选，
 * 不再回落 null）。列表为空（尚未加载）时返回 stored 原值，避免抖动。
 */
export function reconcileSelected(
  projects: ActiveProject[],
  stored: string | null,
): string | null {
  if (projects.length === 0) return stored;
  if (stored && projects.some((p) => p.id === stored)) return stored;
  return findDefaultProjectId(projects);
}
