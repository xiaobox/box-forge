import { ArrowRight, Flame } from "lucide-react";
import { Link } from "react-router-dom";
import { HomeHero } from "../features/home-hero/components/HomeHero";
import { InspirationWall } from "../features/home-inspiration/components/InspirationWall";
import { ForgeLeaderboard } from "../features/home-leaderboard/components/ForgeLeaderboard";

/** 首页两屏结构（2026-06-11 重排）：
 *  第一屏 = 纯沉浸 hero（媒体墙满屏 + 标语 + 两枚大 CTA，HomeHero）；
 *  第二屏 = 「工坊动态」实底内容区 —— 左 ⅔ 灵感墙（可点、轮换）+ 右 ⅓ 锻造榜，
 *  区头统一挂「正在出炉」标题（灵感墙原中央标题收编至此，避免双标题）；收尾 footer。
 *  两大区块各自 feature 内聚自取数据，本页只负责组装。
 *  （顶栏在深 hero 上的底色由 AppShell 自身的 bg-bg/70 + backdrop-blur 提供。） */
export function HomePage() {
  return (
    <div className="home">
      <HomeHero />

      <section
        id="home-pulse"
        className="home-pulse"
        aria-labelledby="home-pulse-title"
      >
        <header className="home-pulse__head">
          <div className="home-pulse__heading">
            <p className="home-pulse__eyebrow">
              <Flame size={12} strokeWidth={2.2} aria-hidden />
              正在出炉 · LIVE FROM THE FORGE
            </p>
            <h2 id="home-pulse-title" className="home-pulse__title">
              看看大家的炉子里，正烧着什么
            </h2>
            <p className="home-pulse__note">
              全员作品随机翻涌，手气好就撞见灵感；右边是当前炉火最旺的工匠。
            </p>
          </div>
          <Link to="/discover" className="home-pulse__more">
            逛逛发现页
            <ArrowRight size={15} strokeWidth={1.9} aria-hidden />
          </Link>
        </header>

        <div className="home-pulse__grid">
          <InspirationWall />
          <div className="home-pulse__board">
            <ForgeLeaderboard />
          </div>
        </div>
      </section>

      <footer className="home-foot">
        <span className="home-foot__tag">每一件，都从这座炉里出来。</span>
      </footer>
    </div>
  );
}
