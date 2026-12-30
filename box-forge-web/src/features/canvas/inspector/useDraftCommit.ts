import { useEffect, useLayoutEffect, useRef, useState } from "react";

interface Edit {
  /** 这一段输入开始时显示的值：判断「有没有改过」的基准，不随后续外部改动而变。 */
  base: string;
  draft: string;
  /**
   * 有没有还没存的输入。有：显示自己的草稿，外部改动不打断；没有（刚聚焦、或停顿刚存上）：显示外部实时的值，
   * 撤销、别的页签的改动照样显示。不用「draft !== base」代替：打字后又删回原样时内容不能在光标下被换掉。
   */
  touched: boolean;
}

interface Pending {
  latest: Edit | null;
  timer: number | null;
  /** Esc：这一段不存。 */
  cancelled: boolean;
  /** 输入法正在组字：组字中途不停顿存。 */
  composing: boolean;
}

export interface DraftCommitOptions {
  /** 给了就在停止输入这么久后先存一次（每次停顿一步撤销）。 */
  idleCommitMs?: number;
  /** Esc 放弃了这次编辑。 */
  onDiscard?: () => void;
}

export interface DraftCommit {
  /** 输入框该显示的值：有还没存的输入时是草稿，否则跟随外部的值。 */
  shown: string;
  onFocus: () => void;
  change: (next: string) => void;
  onCompositionStart: () => void;
  onCompositionEnd: () => void;
  /** 离开输入框：存；Esc 过则放弃；没收下的留着。 */
  finish: () => void;
  /** Esc：这一段不存（调用方随后让输入框失焦）。 */
  cancel: () => void;
  isComposing: () => boolean;
}

/**
 * 浮层输入框的草稿与提交规则（自 DraftField 抽出，DraftField 与提示词编辑器共用）：
 * 打字只改草稿；离开时存；Esc 放弃还没存的这一段；停顿 idleCommitMs 先存一次，组字中不存；
 * 提交没被收下（onCommit 返回 false）时留着草稿；没有还没存的输入时跟随外部的值；卸载前补存。
 */
export function useDraftCommit(
  value: string,
  onCommit: (value: string) => boolean | void,
  { idleCommitMs, onDiscard }: DraftCommitOptions = {},
): DraftCommit {
  const [edit, setEdit] = useState<Edit | null>(null);
  const pending = useRef<Pending>({ latest: null, timer: null, cancelled: false, composing: false });
  const commitRef = useRef(onCommit);
  useLayoutEffect(() => {
    commitRef.current = onCommit;
  });

  // 输入框被摘掉（浮层关闭、换选节点）时浏览器不补发失焦：还没存的在卸载前存上
  useEffect(() => {
    const state = pending;
    const commit = commitRef;
    return () => {
      const { latest, timer, cancelled } = state.current;
      if (timer !== null) window.clearTimeout(timer);
      if (!cancelled && latest?.touched && latest.draft !== latest.base) commit.current(latest.draft);
    };
  }, []);

  function update(next: Edit | null) {
    pending.current.latest = next;
    setEdit(next);
  }

  function clearTimer() {
    if (pending.current.timer !== null) window.clearTimeout(pending.current.timer);
    pending.current.timer = null;
  }

  function flushIdle() {
    pending.current.timer = null;
    const latest = pending.current.latest;
    if (!latest?.touched || pending.current.composing) return;
    if (latest.draft !== latest.base && commitRef.current(latest.draft) === false) return;
    // 存上了：回到跟随外部值（此刻外部值就是刚存的这句）
    update({ base: latest.draft, draft: latest.draft, touched: false });
  }

  function scheduleIdle() {
    if (!idleCommitMs) return;
    clearTimer();
    pending.current.timer = window.setTimeout(flushIdle, idleCommitMs);
  }

  return {
    shown: edit?.touched ? edit.draft : value,
    onFocus: () => {
      pending.current.cancelled = false;
      // 上次没收下的内容还留着：接着改
      if (pending.current.latest?.touched) return;
      update({ base: value, draft: value, touched: false });
    },
    change: (next) => {
      const latest = pending.current.latest;
      // 新的一段输入从此刻显示的值算起（没打过字时显示的是外部的值）
      const base = latest?.touched ? latest.base : value;
      update({ base, draft: next, touched: true });
      if (!pending.current.composing) scheduleIdle();
    },
    onCompositionStart: () => {
      pending.current.composing = true;
      clearTimer();
    },
    onCompositionEnd: () => {
      pending.current.composing = false;
      scheduleIdle();
    },
    finish: () => {
      clearTimer();
      const latest = pending.current.latest;
      const cancelled = pending.current.cancelled;
      pending.current.cancelled = false;
      pending.current.composing = false;
      if (cancelled) {
        update(null);
        onDiscard?.();
        return;
      }
      const rejected = !!latest?.touched && latest.draft !== latest.base && onCommit(latest.draft) === false;
      // 没收下：留着用户打的内容（不换回原值配一句报错）；收下了或没改过：跟随外部的值
      update(rejected ? latest : null);
    },
    cancel: () => {
      pending.current.cancelled = true;
    },
    isComposing: () => pending.current.composing,
  };
}
