import type { LibraryProjectFacet } from "../api";
import { resolveSwatchColor } from "../../../shared/projectColors";

export type KindFilter = "all" | "image" | "video" | "digital_human" | "audio" | "text";
export type DateFilter = "today" | "week" | "month" | "all";
export type SourceFilter = "all" | "canvas";

const kindOptions: { value: KindFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "image", label: "图像" },
  { value: "video", label: "视频" },
  { value: "digital_human", label: "数字人" },
  { value: "audio", label: "语音" },
  { value: "text", label: "文本" },
];

const dateOptions: { value: DateFilter; label: string }[] = [
  { value: "today", label: "今日" },
  { value: "week", label: "本周" },
  { value: "month", label: "本月" },
  { value: "all", label: "全部" },
];

const sourceOptions: { value: SourceFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "canvas", label: "画布" },
];

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        "rounded-full px-3.5 py-1.5 text-sm transition-colors duration-instant ease-move " +
        (active
          ? "bg-ember-500 font-medium text-fg-on-ember border border-transparent shadow-[0_0_0_1px_rgb(var(--ember-500-rgb)/0.35)]"
          : "bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg border border-transparent")
      }
    >
      {children}
    </button>
  );
}

function FilterGroup({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="shrink-0 text-xs font-medium text-fg-subtle">
        {label}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

function ProjectVisual({ project }: { project: LibraryProjectFacet }) {
  if (project.icon_url) {
    return (
      <img
        src={project.icon_url}
        alt=""
        aria-hidden
        className="h-3.5 w-3.5 shrink-0 rounded-sm object-cover"
        loading="lazy"
      />
    );
  }
  const swatchColor = resolveSwatchColor(project.color);
  if (!swatchColor) return null;
  return (
    <span
      aria-hidden
      className="h-2 w-2 shrink-0 rounded-full"
      style={{ backgroundColor: swatchColor }}
    />
  );
}

interface Props {
  kindFilter: KindFilter;
  setKindFilter: (v: KindFilter) => void;
  dateFilter: DateFilter;
  setDateFilter: (v: DateFilter) => void;
  projectId: string | null;
  setProjectId: (v: string | null) => void;
  projects: LibraryProjectFacet[];
  /** 显示「文本」分类（文本作品只在画布里产生：开通了画布才显示）。 */
  showText?: boolean;
  sourceFilter: SourceFilter;
  setSourceFilter: (v: SourceFilter) => void;
  /** 显示「来源」一组（与「文本」分类同一口径：开通了画布才显示）。 */
  showSource?: boolean;
}

/**
 * Library 顶部 sticky 筛选条：类型（全部 / 图像 / 视频 / 数字人 / 语音 / 文本（开通画布才显示））+
 * 时间（今日 / 本周 / 本月 / 全部）+ 来源（全部 / 画布，开通画布才显示）+ 项目。保持轻量 chip 交互。
 */
export function LibraryFilters({
  kindFilter,
  setKindFilter,
  dateFilter,
  setDateFilter,
  projectId,
  setProjectId,
  projects,
  showText = true,
  sourceFilter,
  setSourceFilter,
  showSource = false,
}: Props) {
  return (
    <div className="sticky top-16 z-20 bg-bg/80 shadow-header-hairline backdrop-blur-md">
      <div className="mx-auto flex max-w-[2160px] flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3.5 sm:px-8 xl:px-12">
        <FilterGroup label="类型">
          {kindOptions.filter((o) => showText || o.value !== "text").map((o) => (
            <FilterChip
              key={o.value}
              active={kindFilter === o.value}
              onClick={() => setKindFilter(o.value)}
            >
              {o.label}
            </FilterChip>
          ))}
        </FilterGroup>
        <span className="hidden h-5 w-px bg-border sm:block" />
        <FilterGroup label="时间">
          {dateOptions.map((o) => (
            <FilterChip
              key={o.value}
              active={dateFilter === o.value}
              onClick={() => setDateFilter(o.value)}
            >
              {o.label}
            </FilterChip>
          ))}
        </FilterGroup>
        {showSource && (
          <>
            <span className="hidden h-5 w-px bg-border sm:block" />
            <FilterGroup label="来源">
              {sourceOptions.map((o) => (
                <FilterChip
                  key={o.value}
                  active={sourceFilter === o.value}
                  onClick={() => setSourceFilter(o.value)}
                >
                  {o.label}
                </FilterChip>
              ))}
            </FilterGroup>
          </>
        )}
        {projects.length > 0 && (
          <>
            <span className="hidden h-5 w-px bg-border sm:block" />
            <FilterGroup label="项目">
              <FilterChip active={projectId === null} onClick={() => setProjectId(null)}>
                全部
              </FilterChip>
              {projects.map((p) => {
                return (
                  <FilterChip
                    key={p.project_id}
                    active={projectId === p.project_id}
                    onClick={() => setProjectId(p.project_id)}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <ProjectVisual project={p} />
                      {p.name}
                    </span>
                  </FilterChip>
                );
              })}
            </FilterGroup>
          </>
        )}
      </div>
    </div>
  );
}
