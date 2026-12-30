import { ArrowDown, ArrowRight, ArrowUp, ChevronsUpDown } from "lucide-react";
import {
  Button,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "../../../../shared/components/forge";
import { cx } from "../../../../shared/components/forge/utils";
import type { UsageSort, UsageSortKey } from "../sortUsageRows";
import type { UsageDimension, UsageMetric, UsageRow } from "../types";
import { DisabledUserBadge } from "../../components/DisabledUserBadge";
import { UsageBar } from "./UsageBar";
import { KindBadges } from "./KindBadges";

interface Props {
  dimension: UsageDimension;
  metric: UsageMetric;
  rows: UsageRow[];
  /** 当前排序（null = 默认顺序）；表格只展示指示，不自己排。 */
  sort?: UsageSort | null;
  /** 点数字列表头的回调，参数为列键；缺省时表头退化为纯文本。 */
  onToggleSort?: (key: UsageSortKey) => void;
  /** dimension=user 时点「查看作品」回调，参数为 user_id。 */
  onViewWorks?: (userId: string) => void;
}

/** 数字列表头：可点切排序，激活列亮 ember 并带方向箭头 + aria-sort。 */
function SortableHeaderCell({
  label,
  sortKey,
  sort,
  onToggleSort,
  className,
}: {
  label: string;
  sortKey: UsageSortKey;
  sort: UsageSort | null | undefined;
  onToggleSort?: (key: UsageSortKey) => void;
  className?: string;
}) {
  const direction = sort?.key === sortKey ? sort.direction : null;
  if (!onToggleSort) {
    return <TableHeaderCell className={className}>{label}</TableHeaderCell>;
  }
  return (
    <TableHeaderCell
      className={className}
      aria-sort={
        direction === "desc" ? "descending" : direction === "asc" ? "ascending" : undefined
      }
    >
      <button
        type="button"
        onClick={() => onToggleSort(sortKey)}
        title="点击切换排序"
        className={cx(
          "group inline-flex items-center gap-1 whitespace-nowrap uppercase tracking-[0.08em] transition-colors duration-instant",
          direction ? "text-ember-text" : "hover:text-fg",
        )}
      >
        {label}
        {direction === "desc" ? (
          <ArrowDown size={12} strokeWidth={2} aria-hidden />
        ) : direction === "asc" ? (
          <ArrowUp size={12} strokeWidth={2} aria-hidden />
        ) : (
          <ChevronsUpDown
            size={12}
            strokeWidth={2}
            aria-hidden
            className="opacity-40 group-hover:opacity-80"
          />
        )}
      </button>
    </TableHeaderCell>
  );
}

/** 排名标签：有 badge 文字（用户 initials / 项目 code）则展示，否则展示序号。 */
function RankBadge({ text, color }: { text: string; color: string | null }) {
  return (
    <span
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-ember-500 to-ember-600 text-xs font-semibold text-fg-on-ember shadow-[0_2px_8px_-3px_rgb(var(--ember-500-rgb)/0.5)]"
      style={color ? { background: color } : undefined}
    >
      {text}
    </span>
  );
}

function windowValue(row: UsageRow, metric: UsageMetric, key: "day" | "week" | "month") {
  if (metric === "task") return row[key];
  return row[`asset_${key}`];
}

function totalValue(row: UsageRow, metric: UsageMetric) {
  return metric === "task" ? row.total : row.asset_total;
}

function kindValues(row: UsageRow, metric: UsageMetric) {
  if (metric === "task") {
    return {
      image: row.image,
      video: row.video,
      digitalHuman: row.digital_human,
      audio: row.audio,
      text: row.text,
    };
  }
  return {
    image: row.asset_image,
    video: row.asset_video,
    digitalHuman: row.asset_digital_human,
    audio: row.asset_audio,
    text: row.asset_text,
  };
}

export function UsageTable({
  dimension,
  metric,
  rows,
  sort,
  onToggleSort,
  onViewWorks,
}: Props) {
  const showActions = dimension === "user";

  if (rows.length === 0) {
    return (
      <EmptyState
        testId="usage-table-empty"
        title="当前范围暂无可统计的数据"
        description="有人开工后，这里会出现产能明细。"
        className="rounded-xl border-border py-16"
      />
    );
  }

  const maxDay = Math.max(1, ...rows.map((r) => windowValue(r, metric, "day")));
  const maxWeek = Math.max(1, ...rows.map((r) => windowValue(r, metric, "week")));
  const maxMonth = Math.max(1, ...rows.map((r) => windowValue(r, metric, "month")));
  // 累计总数按列内最大值的位数留宽（含千位分隔符）：各行类型标签的起点对齐。
  const totalCh = Math.max(...rows.map((r) => totalValue(r, metric))).toLocaleString("en-US").length;

  return (
    <TableContainer>
      <Table className="min-w-[960px] table-fixed">
        <colgroup>
          <col className="w-[22%]" />
          <col style={{ width: showActions ? "10%" : "12%" }} />
          <col style={{ width: showActions ? "10%" : "12%" }} />
          <col style={{ width: showActions ? "10%" : "12%" }} />
          <col style={{ width: showActions ? "38%" : "42%" }} />
          {showActions && <col className="w-[10%]" />}
        </colgroup>
        <TableHead>
          <TableHeaderRow>
            <TableHeaderCell>维度</TableHeaderCell>
            <SortableHeaderCell label="今日" sortKey="day" sort={sort} onToggleSort={onToggleSort} />
            <SortableHeaderCell label="本周" sortKey="week" sort={sort} onToggleSort={onToggleSort} />
            <SortableHeaderCell label="本月" sortKey="month" sort={sort} onToggleSort={onToggleSort} />
            <SortableHeaderCell
              label={metric === "asset" ? "累计作品" : "累计任务"}
              sortKey="total"
              sort={sort}
              onToggleSort={onToggleSort}
            />
            {showActions && <TableHeaderCell>操作</TableHeaderCell>}
          </TableHeaderRow>
        </TableHead>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow
              key={r.key ?? `unassigned-${i}`}
              data-testid="usage-row"
            >
              <TableCell>
                <div className="flex items-center gap-3">
                  <RankBadge text={r.badge ?? String(i + 1)} color={r.color} />
                  <div className="flex min-w-0 flex-col">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        data-testid="usage-row-label"
                        className="truncate font-medium text-fg"
                      >
                        {r.label}
                      </span>
                      {r.disabled && <DisabledUserBadge />}
                    </span>
                    {r.sublabel && (
                      <span className="truncate text-xs text-fg-subtle">
                        {r.sublabel}
                      </span>
                    )}
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <UsageBar value={windowValue(r, metric, "day")} max={maxDay} />
              </TableCell>
              <TableCell>
                <UsageBar value={windowValue(r, metric, "week")} max={maxWeek} />
              </TableCell>
              <TableCell>
                <UsageBar value={windowValue(r, metric, "month")} max={maxMonth} />
              </TableCell>
              <TableCell>
                <div className="flex items-baseline gap-4">
                  <span
                    data-testid="usage-total"
                    className="shrink-0 text-right text-sm font-semibold tabular-nums text-fg"
                    style={{ minWidth: `${totalCh}ch` }}
                  >
                    {totalValue(r, metric).toLocaleString("en-US")}
                  </span>
                  <KindBadges {...kindValues(r, metric)} />
                </div>
              </TableCell>
              {showActions && (
                <TableCell>
                  {r.user_id && (
                    <Button
                      type="button"
                      onClick={() => onViewWorks?.(r.user_id as string)}
                      variant="ghost"
                      size="sm"
                      iconRight={<ArrowRight size={13} strokeWidth={2} />}
                      className="h-8 whitespace-nowrap px-2.5 text-xs text-ember-text hover:bg-ember-500/10"
                    >
                      查看作品
                    </Button>
                  )}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
