import * as SelectPrimitive from "@radix-ui/react-select";
import { ChevronDown } from "lucide-react";
import { SelectContent, SelectItem } from "../../../../shared/components/forge";
import { useEffect } from "react";
import { useCanvasEditor, useCanvasUiStore } from "../../editor/CanvasEditorContext";
import { selectOption } from "../../lib/dropdown";
import { useCanvasDocStore } from "../../store/useCanvasDocument";
import type { DropdownData } from "../../types";

/**
 * Dropdown 在卡片上直接选（PRD §6.2）；写入只改 selected，不带上整份选项，避免盖掉别处刚改的选项。
 * 外层 nodrag / nopan / nokey：在下拉上按下不拖卡片、不平移画布，聚焦时方向键不挪节点。
 */
export function DropdownBody({ id, name, data }: { id: string; name: string; data: DropdownData }) {
  const { readonly } = useCanvasEditor();
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  // 下拉开着时卡片被卸下（节点删了、移出视口不再渲染）：Radix 不会再报「关了」，这里补一次，浮层不会一直让着它
  useEffect(() => () => ui.getState().setCardMenu(id, false), [ui, id]);
  if (data.options.length === 0) {
    return (
      <p className="text-xs text-fg-subtle">{readonly ? "还没有选项" : "还没有选项，选中节点后在浮层里添加"}</p>
    );
  }
  if (readonly) {
    return (
      <p className="flex h-8 min-w-0 items-center rounded-md border border-border bg-surface-2/40 px-2.5 text-sm text-fg">
        {data.selected ? (
          <span className="truncate" title={data.selected}>
            {data.selected}
          </span>
        ) : (
          <span className="text-fg-subtle">还没有选中选项</span>
        )}
      </p>
    );
  }
  return (
    <div className="nodrag nopan nokey">
      <SelectPrimitive.Root
        // 下拉开着期间浮层先让开（同一时刻只有一层弹层）；从这里选中的节点也不自动弹浮层
        onOpenChange={(open) => ui.getState().setCardMenu(id, open)}
        value={data.selected ?? ""}
        onValueChange={(value) => {
          // 空串是 Radix 隐藏原生 select 复位时冒出的虚假回调，不是用户选的
          if (!value) return;
          const next = selectOption(data, value);
          if (next === data || next.selected === data.selected) return;
          store.getState().commit([{ op: "set", path: ["nodes", id, "data", "selected"], value: next.selected }], {
            label: "选择选项",
          });
        }}
      >
        {/* 卡片里的紧凑触发器：共享 SelectTrigger 是表单尺寸（h-10），在 248 宽的卡片里太重 */}
        <SelectPrimitive.Trigger
          aria-label={`${name} 的当前选项`}
          className="flex h-8 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-surface-2/60 px-2.5 text-left text-sm text-fg outline-none transition-colors duration-instant hover:border-border-strong hover:bg-surface-2 focus-visible:border-ember-500/60 focus-visible:ring-2 focus-visible:ring-ember-500/30 data-[state=open]:border-border-strong data-[state=open]:bg-surface-2"
        >
          {data.selected ? (
            <span className="truncate" title={data.selected}>
              {data.selected}
            </span>
          ) : (
            <span className="truncate text-fg-subtle">请选择一个选项</span>
          )}
          <SelectPrimitive.Icon asChild>
            <ChevronDown size={14} strokeWidth={1.75} className="shrink-0 text-fg-subtle" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        {/* 选项列表挂在 body 上，但 React 事件仍沿组件树冒泡到节点：nokey 让方向键、Esc 只归下拉（不挪节点、不取消选中） */}
        <SelectContent className="nokey max-w-[min(20rem,calc(100vw-2rem))]">
          {data.options.map((option) => (
            <SelectItem key={option} value={option} className="break-words">
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </SelectPrimitive.Root>
    </div>
  );
}
