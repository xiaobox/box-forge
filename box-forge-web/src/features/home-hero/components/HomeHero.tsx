import { useMemo } from "react";
import type { CSSProperties, MouseEvent } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  ChevronDown,
  Code,
  Compass,
  Film,
  Hammer,
  Workflow,
  Library,
} from "lucide-react";
import { useAuthStore } from "../../auth/store";
import { useQuoteCycle } from "../hooks/useQuoteCycle";
import { HeroMediaWall } from "./HeroMediaWall";

/** 炉前两枚主 CTA —— 不写「开图炉/开视频炉」，写工坊里真说的动作。
 *  2026-06-11 起炉门卡片壳退役，纯按钮化（forge / anvil 的 hero 语境版）。 */
const ctas = [
  { to: "/t2i", verb: "锻一帧", tone: "forge" as const, Icon: Hammer },
  { to: "/t2v", verb: "炼一段", tone: "anvil" as const, Icon: Film },
] as const;

const quickLinks = [
  { to: "/discover", label: "看作品墙", Icon: Compass, external: false },
  { to: "/library", label: "回作品库", Icon: Library, external: false },
  // 相对路径同源:dev 由 vite proxy 转发,生产由 Caddy @api 转发到 FastAPI /docs
  { to: "/docs", label: "API 炉门", Icon: Code, external: true },
] as const;

/** 火星只在熔流一侧上升（左侧让位给文案），≤8 守 DESIGN motif 预算 */
const heroSparks = [
  { left: "56%", top: "72%", delay: "0s", dur: "4.4s" },
  { left: "62%", top: "58%", delay: "0.7s", dur: "5.1s" },
  { left: "69%", top: "67%", delay: "1.3s", dur: "4.0s" },
  { left: "76%", top: "53%", delay: "0.3s", dur: "5.5s" },
  { left: "66%", top: "76%", delay: "1.9s", dur: "4.7s" },
  { left: "73%", top: "61%", delay: "2.4s", dur: "5.3s" },
  { left: "60%", top: "64%", delay: "1.0s", dur: "4.9s" },
  { left: "80%", top: "70%", delay: "0.9s", dur: "5.7s" },
] as const;

/** 副标题轮播的创作提示。count=0 兜底态 index 恒 0 → 天然落回第一句。 */
const HERO_QUOTES = [
  "从一张参考图，展开一组分镜。",
  "用首帧和尾帧，决定镜头的起点与终点。",
  "打开喜欢的作品，沿用它的提示词再试一次。",
] as const;

/** scroll cue 点击平滑滚到第二屏「工坊动态」；reduced-motion 直接跳。
 *  目标节点不在(异常路由结构)时不拦截,走 href="#home-pulse" 默认锚点行为兜底。 */
function scrollToPulse(e: MouseEvent<HTMLAnchorElement>) {
  const target = document.getElementById("home-pulse");
  if (!target) return;
  e.preventDefault();
  const reduce =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/** 首页 hero：纯沉浸首屏（2026-06-11 重排 —— 锻造榜移去第二屏，炉门卡片壳退役）。
 *  动态熔炉媒体墙（全员真实作品多列缓慢漂移，HeroMediaWall）满屏打底，
 *  用主题底色保证标语可读；内容只剩一组：超大标语 + 金句轮播 + 两枚大 CTA，
 *  左下一行小型 quicklinks，底部居中 scroll cue 指向下一屏。墙是氛围层不是焦点内容 ——
 *  无署名无导航，真实作品的浏览语义留给第二屏灵感墙和发现页。 */
export function HomeHero() {
  const user = useAuthStore((s) => s.user);
  const firstName = user?.name?.split("·")[0]?.trim() ?? user?.name ?? "工匠";

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 6) return "夜炉未熄";
    if (hour < 12) return "早炉开火";
    if (hour < 14) return "午间回火";
    if (hour < 18) return "下午续炉";
    if (hour < 22) return "晚炉正旺";
    return "深夜加热";
  }, []);

  const quoteIndex = useQuoteCycle(HERO_QUOTES.length);
  const subtitle = HERO_QUOTES[quoteIndex];

  return (
    <section className="home-hero" aria-label="box-forge 炉前">
      <HeroMediaWall />
      <div className="home-hero__scrim" aria-hidden />
      <div className="home-hero__sparks" aria-hidden>
        {heroSparks.map((s) => (
          <span
            key={`${s.left}-${s.top}`}
            className="ember-spark"
            style={
              {
                left: s.left,
                top: s.top,
                "--ember-delay": s.delay,
                "--ember-duration": s.dur,
              } as CSSProperties
            }
          />
        ))}
      </div>

      <div className="home-hero__inner">
        <div className="home-hero__lead">
          <p className="home-overline">
            <span className="home-wordmark">box-forge</span>
            <span className="home-rule" aria-hidden />
            <span className="home-almanac">
              {greeting}，{firstName} · 今日 <b>宜锻造</b> <i>忌空想</i>
            </span>
          </p>

          <h1 className="home-title">
            <span className="home-title__cold">凡所想，</span>
            <br />
            <span className="home-title__cold">皆</span>
            <span className="home-title__hot">可锻。</span>
          </h1>

          <p className="home-en">All that is imagined can be forged</p>

          <p className="home-sub">
            <span key={subtitle} className="home-sub__line">
              {subtitle}
            </span>
          </p>

          <div className="home-ctas">
            {ctas.map(({ to, verb, tone, Icon }) => (
              <Link
                key={to}
                to={to}
                className={`home-cta home-cta--${tone}${tone === "forge" ? " heated-edge" : ""}`}
              >
                <Icon size={20} strokeWidth={1.9} aria-hidden />
                {verb}
                <ArrowUpRight
                  className="home-cta__arrow"
                  size={17}
                  strokeWidth={2}
                  aria-hidden
                />
              </Link>
            ))}
          </div>
        </div>

        <nav className="home-quicklinks" aria-label="首屏次级入口">
          {user?.canvas_enabled && (
            <Link to="/canvas">
              <Workflow size={14} strokeWidth={1.75} aria-hidden />
              打开画布
            </Link>
          )}
          {quickLinks.map(({ to, label, Icon, external }) =>
            external ? (
              <a key={to} href={to} target="_blank" rel="noreferrer">
                <Icon size={14} strokeWidth={1.75} aria-hidden />
                {label}
              </a>
            ) : (
              <Link key={to} to={to}>
                <Icon size={14} strokeWidth={1.75} aria-hidden />
                {label}
              </Link>
            ),
          )}
        </nav>
      </div>

      <a className="home-scroll-cue" href="#home-pulse" onClick={scrollToPulse}>
        工坊动态
        <ChevronDown size={15} strokeWidth={1.75} aria-hidden />
      </a>
    </section>
  );
}
