import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { cx } from "../../../shared/components/forge/utils";
import { decisionGroups, type DecisionRow } from "../lib/runAll";
import type { CanvasRunDecision } from "../types";

interface Props {
  decisions: readonly CanvasRunDecision[];
  nodeName: (nodeId: string) => string | null;
  /** 点节点名：关弹窗并定位到画布上的这个节点。 */
  onLocate: (nodeId: string) => void;
}

function Group({ title, rows, onLocate }: { title: string; rows: DecisionRow[]; onLocate: (nodeId: string) => void }) {
  const titleId = useId();
  return (
    <div>
      <p id={titleId} className="px-1 text-xs font-medium text-fg-muted">
        {title}
      </p>
      <ul aria-labelledby={titleId} className="mt-1 space-y-0.5">
        {rows.map((row) => (
          <li key={row.nodeId} className="flex min-w-0 items-baseline gap-2 px-1 py-0.5 text-sm">
            {row.locatable ? (
              <button
                type="button"
                aria-label={`定位到「${row.name}」`}
                onClick={() => onLocate(row.nodeId)}
                className="min-w-0 truncate rounded-sm text-left text-fg underline-offset-2 transition-colors duration-instant hover:text-ember-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
              >
                {row.name}
              </button>
            ) : (
              <span className="min-w-0 truncate text-fg-muted">{row.name}</span>
            )}
            {row.detail && <span className="shrink-0 text-xs text-fg-muted">{row.detail}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * 运行全部确认弹窗里可展开的「查看明细」（2026-10-05）：哪些节点会生成、为什么（类别 · 原因），哪些沿用上次结果。
 * 挂在弹窗内容里：弹窗收起就卸下，下次打开恢复收起。
 */
export function RunAllDetails({ decisions, nodeName, onLocate }: Props) {
  const [open, setOpen] = useState(false);
  const regionId = useId();
  if (decisions.length === 0) return null;
  const { calls, reused } = decisionGroups(decisions, nodeName);
  return (
    <div className="mt-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 rounded-sm text-xs text-fg-muted transition-colors duration-instant hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
      >
        {open ? "收起明细" : "查看明细"}
        <ChevronDown size={13} aria-hidden className={cx("transition-transform duration-short ease-move", open && "rotate-180")} />
      </button>
      {open && (
        <div
          id={regionId}
          className="forge-scroll-thin mt-2 max-h-56 space-y-3 overflow-y-auto rounded-md border border-border bg-surface-2/40 p-2"
        >
          {calls.length > 0 && <Group title={`会生成（${calls.length}）`} rows={calls} onLocate={onLocate} />}
          {reused.length > 0 && <Group title={`沿用上次结果（${reused.length}）`} rows={reused} onLocate={onLocate} />}
        </div>
      )}
    </div>
  );
}
