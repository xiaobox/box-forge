import { useCallback, useEffect, useRef } from "react";

/**
 * 「焦点在这个按钮上」的记号：按钮因状态变化卸下（运行结束「停止」换成「运行全部」、本节点开始运行主按钮换成状态行）时，
 * 只有用户最后的操作还停在它上面，才把焦点交接出去，不让焦点掉到页面上（B-3、终审 N-1）。
 * 按钮获得焦点时置上；之后用户在页面上任何别处按下指针（点画布空白处之类）、或焦点移到别的元素，就作废。
 * 不看失焦那一刻按钮是不是置灰：按钮置灰时浏览器把焦点挪到页面，Chromium 不派发失焦，WebKit / Firefox 晚到、到时按钮
 * 已置灰，分辨不出「界面换了状态」还是「用户离开了」。页面上的监听只在记号存在期间挂着，作废、交接或组件卸下时摘掉。
 */
export function useFocusHandoff<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  /** 摘掉页面监听；记号存在 = 它不为空。 */
  const detach = useRef<(() => void) | null>(null);
  const release = useCallback(() => {
    detach.current?.();
    detach.current = null;
  }, []);
  const onFocus = useCallback(() => {
    if (detach.current) return;
    const onElsewhere = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && ref.current?.contains(target)) return;
      release();
    };
    document.addEventListener("pointerdown", onElsewhere, true);
    document.addEventListener("focusin", onElsewhere, true);
    detach.current = () => {
      document.removeEventListener("pointerdown", onElsewhere, true);
      document.removeEventListener("focusin", onElsewhere, true);
    };
  }, [release]);
  /** 交接时取走记号：返回之前是不是持有，并作废（一次只交接一次）。 */
  const take = useCallback(() => {
    const held = detach.current !== null;
    release();
    return held;
  }, [release]);
  useEffect(() => release, [release]);
  return { ref, onFocus, take };
}
