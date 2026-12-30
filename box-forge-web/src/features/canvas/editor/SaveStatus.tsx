import { Check, CircleAlert, CloudAlert } from "lucide-react";
import { cx } from "../../../shared/components/forge/utils";
import type { SaveState } from "../store/canvasDocStore";
import { useCanvasDocStore, useCanvasDocument } from "../store/useCanvasDocument";

const TEXT: Record<SaveState, string> = {
  saved: "已保存",
  saving: "保存中",
  retrying: "网络不稳，正在重试",
  error: "保存失败",
};

/** 值得打断读屏的只有这两种：拖动、打字时「保存中 / 已保存」来回切，不反复播报。 */
const ANNOUNCED: ReadonlySet<SaveState> = new Set<SaveState>(["retrying", "error"]);

/**
 * 自动保存状态（spec E1）：已保存 / 保存中 / 保存失败 · 重试。没有「保存」按钮。
 * 播报区常驻，只在「网络不稳 / 保存失败」时写入文字；这时看得见的那行文字不再重复读。
 */
export function SaveStatus() {
  const store = useCanvasDocStore();
  const save = useCanvasDocument((s) => s.save);
  const announced = ANNOUNCED.has(save);
  return (
    <span
      data-save-state={save}
      className={cx(
        "inline-flex items-center gap-1.5 whitespace-nowrap text-xs",
        save === "error" ? "text-error" : save === "retrying" ? "text-warning" : "text-fg-subtle",
      )}
    >
      {save === "saved" && <Check size={13} strokeWidth={2} aria-hidden />}
      {save === "saving" && (
        <span className="forge-dots" aria-hidden>
          <span />
          <span />
          <span />
        </span>
      )}
      {save === "retrying" && <CloudAlert size={13} strokeWidth={2} aria-hidden />}
      {save === "error" && <CircleAlert size={13} strokeWidth={2} aria-hidden />}
      <span aria-hidden={announced || undefined}>{TEXT[save]}</span>
      {save === "error" && (
        <>
          <span aria-hidden>·</span>
          <button
            type="button"
            onClick={() => store.getState().retrySave()}
            className="font-medium text-ember-text underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
          >
            重试
          </button>
        </>
      )}
      <span role="status" aria-live="polite" className="sr-only">
        {announced ? TEXT[save] : ""}
      </span>
    </span>
  );
}
