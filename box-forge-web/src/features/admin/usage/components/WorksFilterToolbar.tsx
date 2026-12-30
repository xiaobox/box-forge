import { ImageIcon, Film, UserRound, AudioLines, FileText, Layers3 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  ToggleGroup,
} from "../../../../shared/components/forge";
import { swatchHex } from "../../projects/projectColors";
import type {
  WorksDateFilter,
  WorksKindFilter,
  WorksProject,
} from "./worksFilters";

const KIND_OPTIONS: Array<{ value: WorksKindFilter; label: string; Icon: typeof Layers3 }> = [
  { value: "all", label: "全部", Icon: Layers3 },
  { value: "image", label: "图片", Icon: ImageIcon },
  { value: "video", label: "视频", Icon: Film },
  { value: "digital_human", label: "数字人", Icon: UserRound },
  { value: "audio", label: "语音", Icon: AudioLines },
  { value: "text", label: "文本", Icon: FileText },
];

const DATE_OPTIONS: Array<{ value: WorksDateFilter; label: string }> = [
  { value: "today", label: "今日" },
  { value: "week", label: "本周" },
  { value: "month", label: "本月" },
  { value: "all", label: "全部" },
];

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="shrink-0 text-xs font-medium text-fg-subtle">
        {label}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

/** 项目 chip 内的视觉前缀：有 icon 用小图标，否则用项目色点（swatchHex 兜底 ember）。 */
function ProjectVisual({ project }: { project: WorksProject }) {
  if (project.iconUrl) {
    return (
      <img
        src={project.iconUrl}
        alt=""
        aria-hidden
        className="h-3.5 w-3.5 shrink-0 rounded-sm object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden
      className="h-2 w-2 shrink-0 rounded-full"
      style={{ backgroundColor: swatchHex(project.color) }}
    />
  );
}

interface Props {
  kind: WorksKindFilter;
  onKindChange: (k: WorksKindFilter) => void;
  date: WorksDateFilter;
  onDateChange: (d: WorksDateFilter) => void;
  /** null = 全部项目。 */
  projectId: string | null;
  onProjectChange: (id: string | null) => void;
  /** 全部启用项目；为空时整组隐藏。 */
  projects: WorksProject[];
}

/**
 * 用户作品页筛选条：类型（全部/图片/视频/数字人/语音/文本）+ 时间（今日/本周/本月/全部）+
 * 项目（全部项目 + 各启用项目）。三组均单选受控，纯展示 —— 映射到查询参数由
 * worksKindToServer / worksDateToSince + projectId 在页面层完成。不显示单项计数。
 */
export function WorksFilterToolbar({
  kind,
  onKindChange,
  date,
  onDateChange,
  projectId,
  onProjectChange,
  projects,
}: Props) {
  const selectedProject = projectId ? projects.find((p) => p.id === projectId) : null;

  return (
    <div className="flex w-full flex-wrap items-center gap-x-5 gap-y-3">
      <FilterGroup label="类型">
        <ToggleGroup
          value={kind}
          onValueChange={onKindChange}
          options={KIND_OPTIONS}
          ariaLabel="作品类型"
          size="sm"
        />
      </FilterGroup>

      <FilterGroup label="时间">
        <ToggleGroup
          value={date}
          onValueChange={onDateChange}
          options={DATE_OPTIONS}
          ariaLabel="日期范围"
          size="sm"
        />
      </FilterGroup>

      {projects.length > 0 && (
        <FilterGroup label="项目">
          <Select
            value={projectId ?? "all"}
            onValueChange={(next) => onProjectChange(next === "all" ? null : next)}
          >
            <SelectTrigger aria-label="项目范围" className="h-8 w-[180px] rounded-md bg-surface-2/80">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                {selectedProject ? (
                  <ProjectVisual project={selectedProject} />
                ) : (
                  <Layers3 size={13} strokeWidth={1.8} className="shrink-0 text-fg-subtle" />
                )}
                <span className="truncate">{selectedProject?.name ?? "全部项目"}</span>
              </span>
            </SelectTrigger>
            <SelectContent className="w-[240px]">
              <SelectItem value="all" className="py-2">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <Layers3 size={13} strokeWidth={1.8} className="shrink-0 text-fg-subtle" />
                  <span className="truncate">全部项目</span>
                </span>
              </SelectItem>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.id} className="py-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <ProjectVisual project={p} />
                    <span className="truncate">{p.name}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterGroup>
      )}
    </div>
  );
}
