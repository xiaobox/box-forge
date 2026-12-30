import { AlertTriangle, RotateCcw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { getErrorMeta } from "../../../data/errorLabels";
import type { Generation } from "../../../lib/types";
import { Button, ProviderIcon } from "../../../shared/components/forge";
import { canvasNodeRunPath } from "../../../shared/generations/routes";

interface Props {
  generation: Generation;
  /** 「再试一次」落到的生成页路径（`/t2v`），拼 `?reuse=<id>` 走既有回填 + reconcile。 */
  retryPath: string;
  /**
   * `compact`：出炉记录网格在宽屏是 4 列，1280px 下每格只有约 160×90，完整密度的四段式
   * 会把「再试一次」挤出 16:9 外。紧凑档收成三行：标题行（标签 + 原因标题同行）、
   * 一行可行动原因、底行 prompt + 药丸按钮。
   */
  density?: "regular" | "compact";
}

/**
 * 作品流里的失败 tile：同尺寸、静音底、友好原因（errorLabels）+ 一键回填重试。
 * 来自画布的失败回画布里那个节点重试（D8）：在生成页重提会脱离画布，节点仍是失败。
 */
export function FeedFailedTile({ generation, retryPath, density = "regular" }: Props) {
  const navigate = useNavigate();
  const meta = getErrorMeta(generation.error_code, generation.error_message, generation.kind);
  const compact = density === "compact";
  const nodeRunId = generation.canvas_node_run_id;
  const retryLabel = nodeRunId ? "回画布重试" : "再试一次";
  const retry = () =>
    navigate(nodeRunId ? canvasNodeRunPath(nodeRunId) : `${retryPath}?reuse=${encodeURIComponent(generation.id)}`);
  return (
    <div
      data-feed-id={generation.id}
      className={
        "relative flex aspect-video flex-col justify-between overflow-hidden rounded-xl border border-error/20 bg-surface-2/70 " +
        (compact ? "p-2.5" : "p-4")
      }
    >
      {compact ? (
        <div className="min-w-0">
          <p className="flex min-w-0 items-center gap-1 text-2xs font-semibold text-error">
            <AlertTriangle size={11} strokeWidth={1.75} className="shrink-0" />
            <span className="shrink-0">这炉没成</span>
            <span aria-hidden className="shrink-0 text-fg-subtle">
              ·
            </span>
            <span className="truncate text-xs font-medium text-fg">{meta.title}</span>
          </p>
          <p className="mt-0.5 truncate text-2xs text-fg-muted">{meta.description}</p>
        </div>
      ) : (
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-error">
            <AlertTriangle size={13} strokeWidth={1.75} />
            这炉没成
          </p>
          <p className="mt-1.5 line-clamp-1 text-sm font-medium text-fg">{meta.title}</p>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-fg-muted">{meta.description}</p>
        </div>
      )}
      <div className={"flex justify-between gap-3 " + (compact ? "items-center" : "items-end")}>
        <div className="flex min-w-0 items-center gap-1.5">
          <ProviderIcon modelId={generation.model_id} size={10} />
          <p className="truncate text-2xs text-fg-subtle">{generation.prompt}</p>
        </div>
        {compact ? (
          <button
            type="button"
            onClick={retry}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-ember-500/30 px-2.5 py-0.5 text-2xs text-ember-text transition-colors duration-instant hover:bg-ember-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
          >
            {retryLabel}
          </button>
        ) : (
          <Button
            type="button"
            variant="anvil"
            size="sm"
            iconLeft={<RotateCcw size={13} strokeWidth={1.75} />}
            onClick={retry}
          >
            {retryLabel}
          </Button>
        )}
      </div>
    </div>
  );
}
