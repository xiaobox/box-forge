import { useEffect } from "react";
import { createPortal } from "react-dom";
import { cx } from "../../../shared/components/forge/utils";
import { hintPlacement } from "../lib/menuPlacement";
import { useCanvasEditor, useCanvasUi, useCanvasUiStore } from "./CanvasEditorContext";

const HINT_MS = 2400;

/**
 * 指针旁的一句话（非法连线、到上限等）：不打断操作，2.4 秒后自己消失；常驻的（拖线途中的说明）等调用方收起。
 * 读屏：一块常驻的 `role="status"` 播报区（看不见），出提示、消失都只换里面的文字——播报区一直在，读屏才稳定念出；
 * 每条提示换一个文字节点，同一句话连出两次也会再念。看得见的胶囊对读屏隐藏，不重复念。
 * 胶囊默认在指针右下；靠右收回来，靠下翻到指针上方（外层定位、里层做开合动画，互不覆盖 transform）。
 * 不跟指针的说明放在画布顶上居中；管理员只读页头多一行只读横幅，再往下放一档，不压住「返回」那一行。
 */
export function CanvasHint() {
  const { readonly } = useCanvasEditor();
  const hint = useCanvasUi((s) => s.hint);
  const ui = useCanvasUiStore();
  useEffect(() => {
    if (!hint || hint.sticky) return;
    const timer = window.setTimeout(() => {
      if (ui.getState().hint?.key === hint.key) ui.getState().clearHint();
    }, HINT_MS);
    return () => window.clearTimeout(timer);
  }, [hint, ui]);
  const placement = hint?.at ? hintPlacement(hint.at, { width: window.innerWidth, height: window.innerHeight }) : null;
  return (
    <>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {hint && <span key={hint.key}>{hint.text}</span>}
      </div>
      {hint &&
        createPortal(
          <div
            key={hint.key}
            aria-hidden
            data-canvas-hint
            data-placement={placement ? (placement.above ? "above" : "below") : "top"}
            style={placement ? { left: placement.left, top: placement.top } : undefined}
            className={cx(
              "pointer-events-none fixed z-50",
              placement?.above && "-translate-y-full",
              !placement && "left-1/2 -translate-x-1/2",
              !placement && (readonly ? "top-40" : "top-28"),
            )}
          >
            <div className="max-w-72 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs leading-relaxed text-fg shadow-elev-2 animate-in fade-in-0 zoom-in-95">
              {hint.text}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
