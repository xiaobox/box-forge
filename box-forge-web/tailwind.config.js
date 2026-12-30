/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  // 主题由 <html data-theme="light|dark"> 驱动(index.html 内联脚本 + useTheme),
  // dark: 变体必须跟 data-theme 而不是默认的 prefers-color-scheme media query,
  // 否则「app 选亮色 + OS 暗色」时 dark: 样式错误生效。
  darkMode: ["selector", '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        // Neutral + accent palettes all use rgb(channels / <alpha-value>) so opacity
        // modifiers (bg-bg/70, border-border/60, ring-fg/[0.06], bg-ember-500/15 …)
        // actually render. Channels live in tokens.css as --*-rgb (per-theme for
        // neutrals). Solid CSS colors use the same channels.
        bg: "rgb(var(--bg-rgb) / <alpha-value>)",
        surface: "rgb(var(--surface-rgb) / <alpha-value>)",
        "surface-2": "rgb(var(--surface-2-rgb) / <alpha-value>)",
        "surface-3": "rgb(var(--surface-3-rgb) / <alpha-value>)",
        border: "rgb(var(--border-rgb) / <alpha-value>)",
        "border-strong": "rgb(var(--border-strong-rgb) / <alpha-value>)",
        fg: "rgb(var(--fg-rgb) / <alpha-value>)",
        "fg-muted": "rgb(var(--fg-muted-rgb) / <alpha-value>)",
        "fg-subtle": "rgb(var(--fg-subtle-rgb) / <alpha-value>)",
        "fg-on-ember": "rgb(var(--fg-on-ember-rgb) / <alpha-value>)",
        ember: {
          50: "rgb(var(--ember-50-rgb) / <alpha-value>)",
          100: "rgb(var(--ember-100-rgb) / <alpha-value>)",
          200: "rgb(var(--ember-200-rgb) / <alpha-value>)",
          300: "rgb(var(--ember-300-rgb) / <alpha-value>)",
          400: "rgb(var(--ember-400-rgb) / <alpha-value>)",
          500: "rgb(var(--ember-500-rgb) / <alpha-value>)",
          600: "rgb(var(--ember-600-rgb) / <alpha-value>)",
          700: "rgb(var(--ember-700-rgb) / <alpha-value>)",
          // "ember 当可读文字"语义色:亮=ember-700 / 暗=ember-300(见 tokens.css)。
          // 用于 Tag/Badge/Alert/激活态/计数强调等 ember 彩字,免手写 dark: 变体。
          text: "rgb(var(--ember-text-rgb) / <alpha-value>)",
        },
        spark: {
          300: "rgb(var(--spark-300-rgb) / <alpha-value>)",
          500: "rgb(var(--spark-500-rgb) / <alpha-value>)",
          700: "rgb(var(--spark-700-rgb) / <alpha-value>)",
          // "spark 当可读文字"语义色:亮=spark-700 / 暗=spark-300(对称 ember-text)。
          text: "rgb(var(--spark-text-rgb) / <alpha-value>)",
        },
        success: "rgb(var(--success-rgb) / <alpha-value>)",
        warning: "rgb(var(--warning-rgb) / <alpha-value>)",
        error: "rgb(var(--error-rgb) / <alpha-value>)",
        info: "rgb(var(--info-rgb) / <alpha-value>)",
      },
      fontFamily: {
        display: "var(--font-display)",
        sans: "var(--font-sans)",
        mono: "var(--font-mono)",
      },
      fontSize: {
        // 2xs(11px)只设字号不带行高:收编自历史 text-[11px] 用法,
        // 行高维持上下文继承,避免 170+ 处微标签换刻度时的逐处行高位移
        "2xs": "11px",
        xs:   ["12px", "16px"],
        sm:   ["14px", "20px"],
        base: ["16px", "24px"],
        lg:   ["20px", "28px"],
        xl:   ["24px", "32px"],
        "2xl": ["32px", "40px"],
        "3xl": ["44px", "52px"],
        // 4xl/5xl 覆盖 Tailwind 默认 36/48px,保证阶梯在 3xl(44)之上单调;
        // 5xl == hero(64) — 语义化 hero 用 text-hero,刻度链用 text-5xl
        "4xl": ["52px", "60px"],
        "5xl": ["64px", "72px"],
        hero: ["64px", "72px"],
      },
      spacing: {
        1:  "var(--space-1)",
        2:  "var(--space-2)",
        3:  "var(--space-3)",
        4:  "var(--space-4)",
        5:  "var(--space-5)",
        6:  "var(--space-6)",
        8:  "var(--space-8)",
        10: "var(--space-10)",
        12: "var(--space-12)",
        16: "var(--space-16)",
        20: "var(--space-20)",
        24: "var(--space-24)",
      },
      borderRadius: {
        xs:   "var(--radius-xs)",
        sm:   "var(--radius-sm)",
        md:   "var(--radius-md)",
        lg:   "var(--radius-lg)",
        xl:   "var(--radius-xl)",
        "2xl": "var(--radius-2xl)",
        full:  "var(--radius-full)",
      },
      boxShadow: {
        "elev-1":     "var(--elev-1)",
        "elev-2":     "var(--elev-2)",
        "elev-3":     "var(--elev-3)",
        "glow-ember": "var(--glow-ember)",
        "glow-spark": "var(--glow-spark)",
        // 顶栏 / sticky 页头底部发丝线,亮暗主题各一(tokens.css)
        "header-hairline": "var(--header-hairline)",
      },
      transitionTimingFunction: {
        enter: "cubic-bezier(0.16, 1, 0.3, 1)",
        exit:  "cubic-bezier(0.7, 0, 0.84, 0)",
        move:  "cubic-bezier(0.4, 0, 0.2, 1)",
      },
      transitionDuration: {
        instant: "80ms",
        short:   "180ms",
        medium:  "320ms",
        long:    "600ms",
        epic:    "1200ms",
      },
      // tailwindcss-animate 的 animate-in/out 默认时长。对齐 --dur-short(180ms,
      // 接口约定 弹层规范);直接烧进 .animate-in 规则,绕开 data-[state] 变体
      // (0,2,0) 比 .duration-*(0,1,0) 特异性高、按元素加 duration-* 压不过的问题。
      // 注意:不要超过 200ms —— AssetCard/ResultGrid/VideoStatusCard 的延迟卸载
      // 按 220ms 收尾,超长 animate-out 会被裁断。
      animationDuration: {
        DEFAULT: "180ms",
      },
      backgroundImage: {
        "forge-glow": "var(--forge-glow)",
      },
    },
  },
  // tailwindcss-animate 提供 animate-in/out + fade/zoom/slide 进出场 utility
  // (Radix data-[state] 弹层开合动画),默认时长见上方 animationDuration.DEFAULT。
  // prefers-reduced-motion 短路在 tokens.css 全局 media query,插件动画一并覆盖。
  plugins: [require("tailwindcss-animate")],
};
