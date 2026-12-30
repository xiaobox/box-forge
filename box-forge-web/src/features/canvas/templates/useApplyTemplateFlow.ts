import { useRef, useState } from "react";
import { userMessage } from "../../../lib/userMessage";
import { useCanvasEditor, useCanvasUiStore } from "../editor/CanvasEditorContext";
import { isCanvasGoneError } from "../lib/canvasUnavailable";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import type { CanvasTemplateDetail } from "../types";
import { CanvasBusyError, CanvasNotEmpty, TemplateChanged } from "./api";
import { templateUndoOps } from "./applyUndo";
import { useApplyTemplate } from "./useTemplates";

export const APPLY_TEMPLATE_LABEL = "应用模版";

/** 预览里那句说明的语气：模版刚更新过是提醒（琥珀），其余是这次没成（红色）。 */
export type ApplyNoticeTone = "warning" | "error";

/**
 * 在这张空白画布上应用模版（spec §7.1 / §7.4）：先等本地改动存好 → 应用 → 接口回的写入并进文档仓库并压一步撤销 → 关掉弹窗、说一句。
 * 画布已经有内容 / 正在运行：关掉弹窗说原因（这两种在弹窗里没有可做的）；模版刚更新过：留在预览里说原因（预览已换成最新）；
 * 画布已删除 / 准入被收回：关掉弹窗，交给「画布已不存在」（同顶栏改名）。
 * 用 await 而不是 mutate 的回调：推送回声比回应先到时画布先有了节点，调用方可能已经卸下，回调会丢。
 * 成功后请画布把视角适应到全部节点（只在发起页签）。在途标记用 ref：同一帧连点两次，state 还没来得及变，第二次会撞上
 * 「画布上已经有内容」，把刚出现的「已应用」换掉。
 */
export function useApplyTemplateFlow(onApplied: () => void) {
  const { canvasId } = useCanvasEditor();
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  const apply = useApplyTemplate(canvasId);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorTone, setErrorTone] = useState<ApplyNoticeTone>("error");

  const fail = (message: string, tone: ApplyNoticeTone = "error") => {
    setError(message);
    setErrorTone(tone);
  };

  const run = async (detail: CanvasTemplateDetail) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setPending(true);
    try {
      if (!(await store.getState().whenSaved())) {
        fail("还有修改没保存上，等保存好再应用");
        return;
      }
      const result = await apply.mutateAsync({ template_id: detail.id, version: detail.version });
      store.getState().adoptExternal({ seq: result.seq, ops: result.ops, label: APPLY_TEMPLATE_LABEL, inverse: templateUndoOps(result.ops) });
      ui.getState().requestFit(result.seq);
      onApplied();
      ui.getState().showHint(`已应用模版「${detail.title}」，可以撤销`);
    } catch (e) {
      if (isCanvasGoneError(e)) {
        onApplied();
        store.getState().notifyGone();
      } else if (e instanceof CanvasNotEmpty || e instanceof CanvasBusyError) {
        onApplied();
        ui.getState().showHint(e.message);
      } else if (e instanceof TemplateChanged) {
        fail(e.message, "warning");
      } else {
        fail(userMessage(e, "没有应用成功，请稍后再试"));
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  return { run, pending, error, errorTone, reset: () => setError(null) };
}
