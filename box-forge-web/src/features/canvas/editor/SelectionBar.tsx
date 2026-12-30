import { useStoreApi } from "@xyflow/react";
import { Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type AnimationEvent, type MouseEvent } from "react";
import { Button } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { useCanvasUi, useCanvasUiStore } from "./CanvasEditorContext";
import { focusUndoLater } from "./focusUndo";
import { useDeleteSelection } from "./useDeleteSelection";

/** 收起动画 180ms；动画事件没来（被系统关掉等）时最多再等这么久就卸下（与就近浮层同值）。 */
const EXIT_FALLBACK_MS = 260;

interface Shown {
  count: number;
  closing: boolean;
}

/** 下一刻条上显示什么：选中 ≥2 个时打开并跟着数字；少于 2 个时带着最后的数字收起。没有变化时原样返回。 */
function nextShown(shown: Shown | null, count: number): Shown | null {
  if (count >= 2) return shown && !shown.closing && shown.count === count ? shown : { count, closing: false };
  return shown && !shown.closing ? { ...shown, closing: true } : shown;
}

/**
 * 多选操作条（2026-10-05 用户选定）：选中 2 个以上节点时贴在画布底部居中，「已选 N 个 · 删除 · 取消选择」。
 * 只数节点（选中里的连线删除时一起删，与 Delete 键同一套）；与我的作品批量删除的浮动操作条同款（胶囊、危险描边的删除）。
 * 居中用 inset-x-0 + mx-auto，不用 transform：开合动画的 transform 会顶掉它，条会从旁边滑进来。开合都是 180ms fade + zoom，
 * 收起时播完再卸下，这期间不接收操作、读屏不读。
 * 用键盘在条上按了删除 / 取消选择，条随之收起：删除后焦点交给顶栏「撤销」，取消后回到刚才选中的第一个节点，不掉到页面上。
 * 用鼠标点的不挪焦点：挪到「撤销」会把它的悬停说明带出来，和画布顶部「可以撤销」的提示说两遍。
 * 读屏：选中数只在常驻的播报区里说，框选拖动中不说（数字每帧在变），松手后说一次。
 */
export function SelectionBar() {
  const ui = useCanvasUiStore();
  const flow = useStoreApi();
  const count = useCanvasUi((s) => s.selectedNodeIds.size);
  const boxSelecting = useCanvasUi((s) => s.boxSelecting);
  const deleteSelection = useDeleteSelection();
  const barRef = useRef<HTMLDivElement>(null);

  const [shown, setShown] = useState<Shown | null>(null);
  const next = nextShown(shown, count);
  if (next !== shown) setShown(next);
  const onExited = useCallback(() => setShown((current) => (current?.closing ? null : current)), []);
  const closing = next?.closing ?? false;
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(onExited, EXIT_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [closing, onExited]);

  // 读屏要说的数字：框选拖动中停在上一次，松手后跟上
  const [spoken, setSpoken] = useState(count);
  const settled = boxSelecting ? spoken : count;
  if (settled !== spoken) setSpoken(settled);

  // 键盘（回车 / 空格）按下按钮产生的 click 没有点击次数（detail = 0），鼠标点的至少是 1
  const keyboardOnBar = (event: MouseEvent) => event.detail === 0 && (barRef.current?.contains(document.activeElement) ?? false);
  const onDelete = (event: MouseEvent) => {
    const handOff = keyboardOnBar(event);
    if (deleteSelection() && handOff) focusUndoLater();
  };
  const onCancel = (event: MouseEvent) => {
    const handOff = keyboardOnBar(event);
    const [first] = ui.getState().selectedNodeIds;
    ui.getState().clearSelection();
    if (handOff) flow.getState().domNode?.querySelector<HTMLElement>(`.react-flow__node[data-id="${first}"]`)?.focus();
  };
  const onAnimationEnd = (event: AnimationEvent<HTMLElement>) => {
    if (closing && event.target === event.currentTarget) onExited();
  };

  return (
    <>
      <div aria-live="polite" aria-atomic="true" data-canvas-selection-live className="sr-only">
        {settled >= 2 ? `已选 ${settled} 个节点` : ""}
      </div>
      {next && (
        <div
          ref={barRef}
          role="group"
          aria-label="已选节点的操作"
          data-canvas-selection-bar
          data-state={closing ? "closed" : "open"}
          aria-hidden={closing || undefined}
          inert={closing}
          onAnimationEnd={onAnimationEnd}
          className={cx(
            "absolute inset-x-0 bottom-4 z-10 mx-auto flex w-fit items-center gap-2 rounded-full border border-border bg-surface py-1.5 pl-4 pr-1.5 shadow-elev-3",
            closing ? "pointer-events-none animate-out fade-out-0 zoom-out-95 fill-mode-forwards" : "animate-in fade-in-0 zoom-in-95",
          )}
        >
          <span className="mr-1 whitespace-nowrap text-xs font-medium text-fg">
            已选 <span className="tabular-nums text-ember-text">{next.count}</span> 个
          </span>
          <Button
            variant="danger"
            size="sm"
            className="rounded-full"
            iconLeft={<Trash2 size={13} strokeWidth={2} />}
            onClick={onDelete}
          >
            删除
          </Button>
          <Button
            variant="anvil"
            size="sm"
            className="rounded-full"
            iconLeft={<X size={13} strokeWidth={1.85} />}
            onClick={onCancel}
          >
            取消选择
          </Button>
        </div>
      )}
    </>
  );
}
