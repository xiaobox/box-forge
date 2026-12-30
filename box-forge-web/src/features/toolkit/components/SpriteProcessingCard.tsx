import { useEffect, useState } from "react";

const STEPS = ["读取像素 · 采样背景", "软 alpha 抠图", "去边缘色污染", "连通域切分 · 裁切导出"];

/** 处理态叠层：扫描线 + 工序 toast。绝对定位，放进 .sp-stage 内。 */
export function SpriteProcessingCard() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((p) => Math.min(p + 1, STEPS.length - 1)), 440);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="sp-scan">
      <span className="sp-scan-line" />
      <div className="sp-toast-proc">
        <span className="sp-dots" aria-hidden>
          <span />
          <span />
          <span />
        </span>
        <div>
          <div className="sp-proc-step">{STEPS[i]}</div>
          <div className="sp-proc-idx">
            第 {i + 1} / {STEPS.length} 步
          </div>
        </div>
      </div>
    </div>
  );
}
