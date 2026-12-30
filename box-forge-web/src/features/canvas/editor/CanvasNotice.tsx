import { CircleAlert, X } from "lucide-react";
import { useEffect } from "react";
import { IconButton } from "../../../shared/components/forge";
import { SAVE_FAILED } from "../store/canvasDocStore";
import { useCanvasDocStore, useCanvasDocument } from "../store/useCanvasDocument";
import { NOTICE_PILL_CLASS } from "./noticeStyles";

const NOTICE_MS = 6000;

/** 被拒绝的改动 / 没存上的说明：画布顶部一行，6 秒后自己消失（「没存上」要等存上才消）。 */
export function CanvasNotice() {
  const store = useCanvasDocStore();
  const notice = useCanvasDocument((s) => s.notice);
  useEffect(() => {
    if (!notice || notice === SAVE_FAILED) return;
    const timer = window.setTimeout(() => {
      if (store.getState().notice === notice) store.getState().dismissNotice();
    }, NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice, store]);
  if (!notice) return null;
  return (
    <div role="alert" className={NOTICE_PILL_CLASS}>
      <CircleAlert size={13} strokeWidth={2} className="shrink-0 text-warning" aria-hidden />
      <span className="min-w-0">{notice}</span>
      <IconButton size="sm" label="知道了" onClick={() => store.getState().dismissNotice()}>
        <X size={13} />
      </IconButton>
    </div>
  );
}
