import { useEffect, useRef } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useFocusNode } from "../hooks/useFocusNode";
import { useCanvasDocument } from "../store/useCanvasDocument";
import { useCanvasUi, useCanvasUiStore } from "./CanvasEditorContext";

/**
 * ?node=<节点 id>（D8 / 通知跳转）：视角就绪后定位到节点，然后把参数从地址里去掉（刷新不再重复定位）。
 * 同一个目标只处理一次：去参数是一次路由跳转，繁忙时会晚一拍，这期间节点被删不能再说「节点已经不在」。
 */
export function FocusNodeFromUrl() {
  const [params, setParams] = useSearchParams();
  // 去参数是一次替换跳转：带上原来的路由状态（如作品页带来的入口状态），不然会被清掉
  const entryState: unknown = useLocation().state;
  const target = params.get("node");
  const ready = useCanvasUi((s) => s.viewportReady);
  const exists = useCanvasDocument((s) => (target ? target in s.snapshot.nodes : false));
  const focusNode = useFocusNode();
  const ui = useCanvasUiStore();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!target) {
      handled.current = null;
      return;
    }
    if (!ready || handled.current === target) return;
    handled.current = target;
    if (exists) focusNode(target);
    // 节点已经不在了：可编辑页与管理员只读页说同一句（只读页也挂提示层，审计 B-L5）
    else ui.getState().showHint("要找的节点已经不在这张画布上了");
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("node");
        return next;
      },
      { replace: true, state: entryState },
    );
  }, [target, ready, exists, focusNode, setParams, ui, entryState]);
  return null;
}
