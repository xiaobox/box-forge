import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useId, type KeyboardEvent } from "react";
import { cx } from "../../../shared/components/forge/utils";
import { MENU_CONTENT_CLASS, MENU_FIT_CLASS, MENU_ITEM_CLASS } from "../home/menuStyles";
import { gridMove, type GridCell } from "../lib/gridNavigation";
import { MENU_COLLISION_PADDING } from "../lib/menuPlacement";
import { addableGroups, NODE_SPECS } from "../lib/nodeRegistry";
import type { NodeType } from "../types";
import { useCanvasEditor } from "./CanvasEditorContext";

/** 方向键在几列之间移动（Radix 菜单自带的上下键会穿过列，这里接管四个方向键）。 */
function moveFocus(event: KeyboardEvent<HTMLDivElement>, at: GridCell, columnSizes: readonly number[]) {
  const next = gridMove(columnSizes, at, event.key);
  if (!next) return;
  const target = event.currentTarget
    .closest('[role="menu"]')
    ?.querySelector<HTMLElement>(`[data-col="${next.col}"][data-row="${next.row}"]`);
  if (!target) return;
  event.preventDefault();
  target.focus();
}

interface Props {
  side: "bottom" | "top";
  sideOffset: number;
  /** 碰撞边界：画布区。 */
  boundary: Element | null;
  onAdd: (type: NodeType) => void;
}

/**
 * 空白引导的「添加节点」面板：输入 / 生成 / 标注三列并排（与左侧工具栏同一分组），约 4 行高，
 * 矮窗口里也能完整展开；每列是一个带名字的分组，读屏按分组读出。位置由调用方按可用空间算好（lib/menuPlacement）。
 */
export function AddNodePanel({ side, sideOffset, boundary, onAdd }: Props) {
  const { templateEdit = false } = useCanvasEditor();
  const groups = addableGroups(templateEdit);
  const columnSizes = groups.map((group) => group.types.length);
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        side={side}
        sideOffset={sideOffset}
        align="center"
        // 位置已按「不盖标题」算好，不让 Radix 自己翻转
        avoidCollisions={false}
        collisionBoundary={boundary}
        collisionPadding={MENU_COLLISION_PADDING}
        className={cx(MENU_CONTENT_CLASS, MENU_FIT_CLASS, "flex")}
      >
        {groups.map((group, col) => (
          <PanelColumn
            key={group.label}
            label={group.label}
            types={group.types}
            col={col}
            columnSizes={columnSizes}
            onAdd={onAdd}
          />
        ))}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  );
}

function PanelColumn({
  label,
  types,
  col,
  columnSizes,
  onAdd,
}: {
  label: string;
  types: readonly NodeType[];
  col: number;
  columnSizes: readonly number[];
  onAdd: (type: NodeType) => void;
}) {
  const labelId = useId();
  return (
    <DropdownMenu.Group
      aria-labelledby={labelId}
      className={cx("flex min-w-32 flex-col", col > 0 && "ml-1 border-l border-border pl-1")}
    >
      <DropdownMenu.Label id={labelId} className="px-2.5 pb-1 pt-1.5 text-2xs font-medium text-fg-subtle">
        {label}
      </DropdownMenu.Label>
      {types.map((type, row) => {
        const spec = NODE_SPECS[type];
        const Icon = spec.icon;
        return (
          <DropdownMenu.Item
            key={type}
            data-col={col}
            data-row={row}
            className={cx(MENU_ITEM_CLASS, "text-fg")}
            onKeyDown={(event) => moveFocus(event, { col, row }, columnSizes)}
            onSelect={() => onAdd(type)}
          >
            <Icon size={14} strokeWidth={1.75} className="text-fg-muted" aria-hidden />
            {spec.label}
          </DropdownMenu.Item>
        );
      })}
    </DropdownMenu.Group>
  );
}
