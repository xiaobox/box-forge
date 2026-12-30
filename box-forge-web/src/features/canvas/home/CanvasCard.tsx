import { Pin } from "lucide-react";
import { Link } from "react-router-dom";
import { ProjectIcon } from "../../../shared/components/forge";
import { relativeTime } from "../../../lib/relativeTime";
import type { CanvasListItem } from "../types";
import { FlowThumbnail } from "./FlowThumbnail";

/**
 * 画布卡片。to / showPin / state：管理员在用户作品页看成员的画布时进只读页、不显示归属人的置顶，
 * 并带上路由状态让只读页的「返回」走后退（第 4 批 §10.4、D46）。不给时与首页一致。
 */
export function CanvasCard({
  item,
  to = `/canvas/${item.id}`,
  showPin = true,
  state,
}: {
  item: CanvasListItem;
  to?: string;
  showPin?: boolean;
  state?: unknown;
}) {
  return (
    <Link
      to={to}
      state={state}
      className="group/card flex flex-col overflow-hidden rounded-lg border border-border bg-surface transition-[border-color,box-shadow,transform] duration-medium ease-move hover:-translate-y-0.5 hover:border-border-strong hover:shadow-elev-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
    >
      <FlowThumbnail thumbnail={item.thumbnail} decorative className="border-b border-border bg-surface-2/60">
        {showPin && item.pinned && (
          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-bg/70 px-2 py-0.5 text-2xs text-fg-muted backdrop-blur-sm">
            <Pin size={10} strokeWidth={2} aria-hidden />
            置顶
          </span>
        )}
      </FlowThumbnail>
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        {item.project_name && (
          <ProjectIcon name={item.project_name} color={item.project_color} iconUrl={item.project_icon_url} decorative />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-fg" title={item.title}>
            {item.title}
          </p>
          <p className="tabular text-2xs text-fg-subtle">更新于 {relativeTime(item.updated_at)}</p>
        </div>
      </div>
    </Link>
  );
}
