import type { ReactNode } from "react";
import { resolveSwatchColor } from "../../projectColors";
import { ATTRIBUTION_BADGE_CLASS } from "./attributionBadge";

interface Props {
  projectName?: string | null;
  projectColor?: string | null;
  projectIconUrl?: string | null;
  teamName?: string | null;
  teamColor?: string | null;
  secondaryTeamName?: string | null;
  secondaryTeamColor?: string | null;
  /** 排在团队 / 项目角标之后、同一换行流里的附加角标（如文本卡的字数）。 */
  trailing?: ReactNode;
  /**
   * 只排一行、不换行：团队 / 项目角标可收缩并截断名字，`trailing` 不收缩。
   * 文本卡用它把「项目 + 字数」压成一行，把高度留给正文。
   */
  singleLine?: boolean;
  className?: string;
}

export function formatTeamAttributionLabel({
  teamName,
  secondaryTeamName,
}: {
  teamName?: string | null;
  secondaryTeamName?: string | null;
}): string | null {
  if (teamName && secondaryTeamName) return `${teamName} / ${secondaryTeamName}`;
  return secondaryTeamName ?? teamName ?? null;
}

function colorDot(color: string | null | undefined) {
  const swatchColor = resolveSwatchColor(color ?? null);
  if (!swatchColor) return null;
  return (
    <span
      aria-hidden
      className="h-1.5 w-1.5 shrink-0 rounded-full"
      style={{ backgroundColor: swatchColor }}
    />
  );
}

export function WorkAttributionBadges({
  projectName,
  projectColor,
  projectIconUrl,
  teamName,
  teamColor,
  secondaryTeamName,
  secondaryTeamColor,
  trailing,
  singleLine = false,
  className = "",
}: Props) {
  const teamLabel = formatTeamAttributionLabel({ teamName, secondaryTeamName });
  if (!teamLabel && !projectName && !trailing) return null;
  const badgeClass = singleLine ? `${ATTRIBUTION_BADGE_CLASS} min-w-0 shrink` : ATTRIBUTION_BADGE_CLASS;

  return (
    <div
      className={`flex max-w-full items-center gap-1 ${singleLine ? "min-w-0 flex-nowrap" : "flex-wrap"} ${className}`}
      data-testid="work-attribution-badges"
    >
      {teamLabel && (
        <span
          className={badgeClass}
          data-testid="work-team-badge"
          title={teamLabel}
        >
          {colorDot(secondaryTeamColor ?? teamColor)}
          <span className="truncate">{teamLabel}</span>
        </span>
      )}
      {projectName && (
        <span
          className={badgeClass}
          data-testid="work-project-badge"
          title={projectName}
        >
          {projectIconUrl ? (
            <img
              src={projectIconUrl}
              alt=""
              aria-hidden
              loading="lazy"
              className="h-3.5 w-3.5 shrink-0 rounded-sm object-cover"
            />
          ) : (
            colorDot(projectColor)
          )}
          <span className="truncate">{projectName}</span>
        </span>
      )}
      {singleLine && trailing ? (
        <span className="inline-flex shrink-0" data-testid="work-attribution-trailing">
          {trailing}
        </span>
      ) : (
        trailing
      )}
    </div>
  );
}
