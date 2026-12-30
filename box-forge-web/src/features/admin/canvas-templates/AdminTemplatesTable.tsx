import { Eye, Lock } from "lucide-react";
import {
  Badge,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "../../../shared/components/forge";
import { relativeTime } from "../../../lib/relativeTime";
import { Hint } from "../../canvas/components/Hint";
import { TemplateRowActions } from "./TemplateRowActions";
import type { AdminCanvasTemplateItem } from "./types";

const OUT_OF_SCOPE = "这个模版不在你的管理范围内";
const SYSTEM_ONLY = "系统模版只有系统管理员能维护";
const EXAMPLE_LOCKED = "示例模版随系统版本更新，不能修改";

/** 不能维护的行为什么不能维护：示例随系统版本更新、谁都不能改；系统模版只归系统管理员（PRD §8.3）；其余是归属人不在你的范围内。 */
function lockedReason(item: AdminCanvasTemplateItem): string {
  if (item.is_example) return EXAMPLE_LOCKED;
  return item.is_system ? SYSTEM_ONLY : OUT_OF_SCOPE;
}

function teamLabel(item: AdminCanvasTemplateItem): string {
  if (item.is_example || item.is_system || !item.owner) return "—";
  const { primary_team_label: primary, secondary_team_label: secondary } = item.owner;
  if (primary && secondary) return `${primary} · ${secondary}`;
  return primary ?? secondary ?? "未分配团队";
}

/** 窄列里的人名 / 团队：有宽度上限、超长省略，悬停看全名；文字仍完整在 DOM 里，读屏读全名。 */
function Clipped({ text, cap }: { text: string; cap: "max-w-28" | "max-w-44" }) {
  return (
    <span className={`block truncate ${cap}`} title={text}>
      {text}
    </span>
  );
}

interface Props {
  items: AdminCanvasTemplateItem[];
  onPreview: (item: AdminCanvasTemplateItem) => void;
  onEdit: (item: AdminCanvasTemplateItem) => void;
  onRename: (item: AdminCanvasTemplateItem) => void;
  onDelete: (item: AdminCanvasTemplateItem) => void;
}

/**
 * 管理中心「画布模版」表格（spec §10.2）：每行露「预览」；能维护的行编辑 / 重命名 / 删除收进行尾「⋯」，
 * 其余在同一位置放锁并悬停说明（两种行的操作列同宽对齐，1280 宽不横向溢出）。
 * 内置示例行只读：只有「预览」，归属人 / 团队 / 最后编辑人显示「—」。
 */
export function AdminTemplatesTable({ items, onPreview, onEdit, onRename, onDelete }: Props) {
  return (
    <TableContainer>
      <Table>
        <TableHead className="whitespace-nowrap">
          <TableHeaderRow>
            <TableHeaderCell>名称</TableHeaderCell>
            <TableHeaderCell>归属人</TableHeaderCell>
            <TableHeaderCell>归属人当前团队</TableHeaderCell>
            <TableHeaderCell>更新时间</TableHeaderCell>
            <TableHeaderCell>最后编辑人</TableHeaderCell>
            <TableHeaderCell className="text-right">操作</TableHeaderCell>
          </TableHeaderRow>
        </TableHead>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <TableCell>
                <div className="flex min-w-40 items-center gap-2">
                  <span className="line-clamp-2 font-medium text-fg" title={item.title}>
                    {item.title}
                  </span>
                  {item.is_example && (
                    <Badge variant="spark" className="shrink-0 whitespace-nowrap">
                      示例
                    </Badge>
                  )}
                  {item.is_system && !item.is_example && (
                    <Badge variant="forge" className="shrink-0 whitespace-nowrap">
                      系统模版
                    </Badge>
                  )}
                </div>
              </TableCell>
              <TableCell className="whitespace-nowrap text-fg-muted">
                <Clipped text={item.owner?.name ?? "—"} cap="max-w-28" />
              </TableCell>
              <TableCell className="whitespace-nowrap text-fg-muted">
                <Clipped text={teamLabel(item)} cap="max-w-44" />
              </TableCell>
              <TableCell className="whitespace-nowrap tabular-nums text-fg-muted">{relativeTime(item.updated_at)}</TableCell>
              <TableCell className="whitespace-nowrap text-fg-muted">
                <Clipped text={item.last_editor?.name ?? "—"} cap="max-w-28" />
              </TableCell>
              <TableCell>
                <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                  <Button variant="ghost" size="sm" iconLeft={<Eye size={13} strokeWidth={1.75} />} onClick={() => onPreview(item)}>
                    预览
                  </Button>
                  {item.can_maintain && !item.is_example ? (
                    <TemplateRowActions
                      title={item.title}
                      onEdit={() => onEdit(item)}
                      onRename={() => onRename(item)}
                      onDelete={() => onDelete(item)}
                    />
                  ) : (
                    <Hint label={lockedReason(item)}>
                      <span
                        role="img"
                        tabIndex={0}
                        aria-label={lockedReason(item)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-fg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
                      >
                        <Lock size={13} strokeWidth={1.75} aria-hidden />
                      </span>
                    </Hint>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
