import { Star } from "lucide-react";
import type { MouseEvent } from "react";
import { useFavorites } from "../hooks/useFavorites";
import { useToggleFavorite } from "../hooks/useToggleFavorite";

interface Props {
  assetId: string;
  favoriteCount?: number;
  /** true 时按钮内联显示次数（弹层版）。卡片版 count 走 badge，不在这里。 */
  showCount?: boolean;
  /** 卡片版（小、hover 浮出）vs 弹层版（带文案）。 */
  variant?: "card" | "modal";
  className?: string;
}

/**
 * 收藏星标。收藏 / 取消收藏都是可逆操作（需要时再点一下就回来），
 * 因此两个方向都**直接 toggle、不弹确认**——乐观更新让星标即时填充/熄灭，
 * 这本身就是反馈（2026-06-11 收口：原「取消收藏？」AlertDialog 与自己的
 * 文案「需要时可以再收藏回来」自相矛盾，且误用了 AlertDialog.Action）。
 */
export function FavoriteStar({
  assetId,
  favoriteCount = 0,
  showCount = false,
  variant = "card",
  className = "",
}: Props) {
  const favorited = useFavorites().has(assetId);
  const { toggle, isPending } = useToggleFavorite();
  const label = favorited ? "已收藏" : "收藏";
  const cardButtonClassName =
    "inline-flex h-6 w-6 items-center justify-center rounded-full border backdrop-blur-md transition-[background,border-color,color,opacity] duration-instant ease-move focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 disabled:opacity-50 " +
    (favorited
      ? "border-ember-500/45 bg-ember-500/20 text-ember-text opacity-100 hover:bg-ember-500/30 hover:text-ember-text"
      : "border-transparent bg-bg/60 text-fg-muted opacity-0 hover:bg-ember-500/20 hover:text-ember-text group-hover:opacity-100");

  const handleToggleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    toggle({ assetId, currentlyFavorited: favorited });
  };

  if (variant === "modal") {
    return (
      <button
        type="button"
        aria-label={label}
        aria-pressed={favorited}
        disabled={isPending}
        onClick={handleToggleClick}
        className={
          "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors duration-instant " +
          (favorited
            ? "bg-ember-500/15 text-ember-text hover:bg-ember-500/25"
            : "bg-surface-2/70 text-fg-muted hover:bg-surface-3 hover:text-fg") +
          " " +
          className
        }
      >
        <Star size={14} strokeWidth={1.75} fill={favorited ? "currentColor" : "none"} />
        {label}
        {showCount && favoriteCount > 0 && (
          <>
            <span>·</span>
            <span className="tabular-nums">{favoriteCount}</span>
          </>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={favorited}
      disabled={isPending}
      onClick={handleToggleClick}
      onKeyDown={(e) => e.stopPropagation()}
      className={cardButtonClassName + " " + className}
    >
      <Star size={11} strokeWidth={1.85} fill={favorited ? "currentColor" : "none"} />
    </button>
  );
}
