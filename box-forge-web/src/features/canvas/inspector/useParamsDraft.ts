import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from "react";
import { IDLE_COMMIT_MS } from "../lib/textLimits";

/**
 * 参数区的草稿：点选类改动立即存（一步撤销）；打字类（isTyping 判定）先显示草稿，停顿或离开参数区再存，
 * 不会一个字一步撤销。有草稿时显示草稿，没有时跟随外部的值（撤销、别的页签）。卸载前把没存的草稿存上。
 */
export function useParamsDraft<V>(value: V, commit: (next: V) => void, isTyping: (prev: V, next: V) => boolean) {
  const [draft, setDraft] = useState<V | null>(null);
  const pending = useRef<{ draft: V | null; timer: number | null }>({ draft: null, timer: null });
  const commitRef = useRef(commit);
  useLayoutEffect(() => {
    commitRef.current = commit;
  });

  const flush = useCallback(() => {
    const state = pending.current;
    if (state.timer !== null) window.clearTimeout(state.timer);
    state.timer = null;
    if (state.draft === null) return;
    const next = state.draft;
    state.draft = null;
    commitRef.current(next);
    setDraft(null);
  }, []);

  useEffect(() => () => flush(), [flush]);

  const shown = draft ?? value;
  const change = (next: V) => {
    const state = pending.current;
    if (state.timer !== null) window.clearTimeout(state.timer);
    state.timer = null;
    if (isTyping(shown, next)) {
      state.draft = next;
      setDraft(next);
      state.timer = window.setTimeout(flush, IDLE_COMMIT_MS);
      return;
    }
    state.draft = null;
    setDraft(null);
    commitRef.current(next);
  };
  const flushOnLeave = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) flush();
  };
  return { shown, change, flushOnLeave };
}
