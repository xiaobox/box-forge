import { cx } from "../../../shared/components/forge/utils";
import { Hint } from "../components/Hint";
import { addableGroups, NODE_SPECS, type NodeTone } from "../lib/nodeRegistry";
import { rejectionMessage } from "../lib/rejectionMessages";
import { useCanvasDocument } from "../store/useCanvasDocument";
import type { NodeType } from "../types";
import { addAndFocusInspector } from "./canvasUiStore";
import { useCanvasEditor, useCanvasUiStore } from "./CanvasEditorContext";

export const TOOLBAR_DRAG_TYPE = "application/x-box-canvas-node";

const TONE_HOVER: Record<NodeTone, string> = {
  neutral: "hover:text-fg",
  ember: "hover:text-ember-text",
  spark: "hover:text-spark-text",
};

function ToolbarButton({ type, full, onAdd }: { type: NodeType; full: boolean; onAdd: (type: NodeType) => void }) {
  const ui = useCanvasUiStore();
  const spec = NODE_SPECS[type];
  const Icon = spec.icon;
  return (
    <Hint
      side="right"
      label={
        <span className="block">
          <span className="font-medium">{spec.label}</span>
          <span className="mt-0.5 block text-fg-muted">{full ? rejectionMessage("too_many_nodes") : spec.hint}</span>
        </span>
      }
    >
      <button
        type="button"
        aria-label={`添加${spec.label}`}
        aria-disabled={full || undefined}
        draggable={!full}
        onClick={(event) => {
          if (full) return;
          // 用键盘按下（回车 / 空格产生的 click 没有点击次数）：建好后焦点交进新节点的浮层，接着就能打字；鼠标点焦点不动
          if (event.detail === 0) addAndFocusInspector(ui, () => onAdd(type));
          else onAdd(type);
        }}
        onDragStart={(event) => {
          event.dataTransfer.setData(TOOLBAR_DRAG_TYPE, type);
          event.dataTransfer.effectAllowed = "copy";
        }}
        className={cx(
          "inline-flex h-9 w-9 items-center justify-center rounded-lg text-fg-muted transition-colors duration-instant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40",
          full ? "cursor-not-allowed opacity-40" : cx("hover:bg-surface-2", TONE_HOVER[spec.tone]),
        )}
      >
        <Icon size={17} strokeWidth={1.75} />
      </button>
    </Hint>
  );
}

/** 左侧悬浮工具栏：按「输入 / 生成 / 标注」分组；点一下加在视口中央，也可以拖到画布上指定位置。 */
export function CanvasToolbar({ onAdd }: { onAdd: (type: NodeType) => void }) {
  const { maxNodes, templateEdit = false } = useCanvasEditor();
  const full = useCanvasDocument((s) => Object.keys(s.snapshot.nodes).length >= maxNodes);
  return (
    <nav
      aria-label="添加节点"
      // 画布区矮于工具栏时不越出画布（在工具栏里滚动）；矮窗口里缩放控件的避让见 canvas.css
      className="forge-scroll-thin absolute left-4 top-1/2 z-10 max-h-[calc(100%-theme(spacing.8))] -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-surface/90 p-1.5 shadow-elev-2 backdrop-blur-md"
    >
      {addableGroups(templateEdit).map((group, index) => (
        <div key={group.label} role="group" aria-label={group.label} className="flex flex-col gap-0.5">
          {index > 0 && <span aria-hidden className="mx-1.5 my-1 h-px bg-border" />}
          {group.types.map((type) => (
            <ToolbarButton key={type} type={type} full={full} onAdd={onAdd} />
          ))}
        </div>
      ))}
    </nav>
  );
}
