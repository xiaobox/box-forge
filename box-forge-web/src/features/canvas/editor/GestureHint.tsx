import { Panel } from "@xyflow/react";
import { useCanvasEditor, useCanvasUi } from "./CanvasEditorContext";

/**
 * 和 React Flow 判断平移 / 缩放手势走哪条分支用同一口径（@xyflow/system 的 isMacOs：userAgent 含 Mac；
 * @xyflow/react 不导出它，这里照抄）。不用 lib/shortcuts 的 isApplePlatform：那里先看 navigator.platform、
 * 还把 iPhone / iPad 算进去，口径不同，提示会和实际手势对不上。
 */
function isMacUserAgent(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");
}

const MAC_HINT = "拖动空白处框选 · 双指滑动平移 · 双指捏合缩放";
// Windows 多用鼠标：拖空白是框选、滚轮只能上下，横向移动只有空格 + 拖动确定可用
const OTHER_HINT = "拖动空白处框选 · 滚轮上下移动 · 空格 + 拖动平移 · Ctrl + 滚轮缩放";

/**
 * 左下角缩放控件旁的一句操作提示（2026-10-05：拖动空白处改为框选后，平移换了手势，得让人知道），
 * 按系统给两种说法（2026-10-07）。
 * 位置在 canvas.css（排在缩放控件右边，矮窗口里随缩放控件一起右移）；不接收指针，在它上面照样能起框选。
 * 只是给鼠标操作的提示，读屏不读。多选操作条出现时（选中 2 个以上节点，只读查看没有这个条）让开：
 * Windows 那句较长，窄一点的画布区会被居中的条压住，框选完眼前已是操作条，不需要再看手势说明。
 */
export function GestureHint() {
  const { readonly } = useCanvasEditor();
  const selectionBarShown = useCanvasUi((s) => !readonly && s.selectedNodeIds.size >= 2);
  if (selectionBarShown) return null;
  return (
    <Panel position="bottom-left" className="canvas-gesture-hint pointer-events-none">
      <p aria-hidden className="flex h-7 items-center whitespace-nowrap rounded-md bg-bg/80 px-2 text-2xs text-fg-subtle">
        {isMacUserAgent() ? MAC_HINT : OTHER_HINT}
      </p>
    </Panel>
  );
}
