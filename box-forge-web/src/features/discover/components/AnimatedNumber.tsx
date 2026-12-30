import { useMemo } from "react";

const DIGITS_LIST = Array.from({ length: 10 }, (_, i) => i);
const TRANSITION_DURATION_MS = 700;
const PER_DIGIT_DELAY_MS = 80;
const TRANSITION_EASING = "cubic-bezier(0.4, 0, 0.2, 1)";

interface DigitSlotProps {
  digit: number;
  delayMs: number;
}

/**
 * 单个数位的竖向滚轮。0-9 十个数字纵向 stack,通过 translateY 滚到目标 digit。
 * 上下被 overflow:hidden 裁剪,只露出当前 digit 一行。
 */
function DigitSlot({ digit, delayMs }: DigitSlotProps) {
  return (
    <span
      data-digit={digit}
      style={{
        display: "inline-block",
        height: "1em",
        lineHeight: 1,
        overflow: "hidden",
        verticalAlign: "baseline",
      }}
    >
      <span
        style={{
          display: "flex",
          flexDirection: "column",
          transform: `translateY(-${digit}em)`,
          transition: `transform ${TRANSITION_DURATION_MS}ms ${TRANSITION_EASING} ${delayMs}ms`,
          willChange: "transform",
        }}
      >
        {DIGITS_LIST.map((d) => (
          <span key={d} style={{ height: "1em", lineHeight: 1 }}>
            {d}
          </span>
        ))}
      </span>
    </span>
  );
}

interface AnimatedNumberProps {
  value: number;
  locale?: string;
  /** 每往高位推迟多少 ms (cascade);0 = 所有位同时翻。默认 80。 */
  perDigitDelayMs?: number;
}

/**
 * Odometer 风格滚动数字:每一位独立竖向滚轮,个位先翻、十位百位 cascade 跟上。
 *
 * - value 变化时 digit slot 的 `data-digit` / `translateY` prop 变化,CSS transition
 *   自动驱动滚动。无 raf、无 setTimeout。
 * - slot 用 key=`d-{从右数索引}` 稳定 identity,位数变化时(如 99→100)低位 slot 重用
 *   做正常滚动,新增的高位 slot 首次 mount 即显示 target digit(无入场动画)。
 * - 千位分隔符按 locale 格式化插入,与 digit slot 视觉对齐。
 */
export function AnimatedNumber({
  value,
  locale = "zh-CN",
  perDigitDelayMs = PER_DIGIT_DELAY_MS,
}: AnimatedNumberProps) {
  const chars = useMemo(
    () => value.toLocaleString(locale).split(""),
    [value, locale],
  );

  return (
    <span
      style={{ display: "inline-flex", alignItems: "baseline" }}
      aria-label={chars.join("")}
    >
      {chars.map((ch, i) => {
        const fromRight = chars.length - 1 - i;
        const isDigit = ch >= "0" && ch <= "9";
        if (!isDigit) {
          return <span key={`sep-${fromRight}`}>{ch}</span>;
        }
        return (
          <DigitSlot
            key={`d-${fromRight}`}
            digit={Number(ch)}
            delayMs={fromRight * perDigitDelayMs}
          />
        );
      })}
    </span>
  );
}
