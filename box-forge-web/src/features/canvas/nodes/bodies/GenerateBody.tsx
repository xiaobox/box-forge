import { Link2 } from "lucide-react";
import { Fragment, useMemo } from "react";
import { Skeleton } from "../../../../shared/components/forge";
import { cx } from "../../../../shared/components/forge/utils";
import { MiniRing } from "../../../../shared/loading";
import { useCardModelName } from "../../hooks/useCanvasModels";
import { useElapsedSeconds } from "../../hooks/useElapsedSeconds";
import { MODE_LABEL, type GenerateNode } from "../../lib/generateNodes";
import { clampedRatio } from "../../lib/mediaRatio";
import { mentionLabelOf } from "../../lib/mentions";
import { isAwaitingOutput } from "../../lib/nodeStatus";
import { nodeErrorText } from "../../lib/problemText";
import { displayPieces, toDisplay, type DisplayPiece } from "../../lib/promptTokens";
import { textOrderSources, upstreamLabel } from "../../lib/upstream";
import { useCanvasDocument } from "../../store/useCanvasDocument";
import type { CanvasAssetPreview, CanvasNodeState, Media } from "../../types";
import { useAssetPreview } from "../assetPreviewsContext";
import { MediaPreview } from "../MediaPreview";
import { PreviewZoom } from "../PreviewZoom";

const OUTPUT: Readonly<Record<GenerateNode["type"], Media>> = {
  gen_text: "text",
  gen_image: "image",
  gen_video: "video",
  gen_voice: "audio",
};
/** 迷你环没有真实进度时的预计时长（只影响环走多快，不显示给用户）。 */
const EXPECTED_SECONDS: Readonly<Record<GenerateNode["type"], number>> = {
  gen_text: 20,
  gen_image: 40,
  gen_video: 120,
  gen_voice: 15,
};
const SHAPE: Readonly<Record<Media, string>> = {
  image: "aspect-video",
  video: "aspect-video",
  audio: "min-h-11",
  text: "min-h-16",
};
/** 语音一行播放条、几行文字放不下进度环：运行中结果区至少这么高，进度盖得住、不溢出到提示词上。 */
const BUSY_MIN: Readonly<Record<Media, string | null>> = {
  image: null,
  video: null,
  audio: "min-h-24",
  text: "min-h-24",
};

/**
 * 刚成功、结果还没到的闪光占位：与运行中同高——有上一份图片 / 视频（运行中显示的就是它）按它的比例，否则按媒体的默认形状。
 */
function AwaitingPlaceholder({ media, last }: { media: Media; last: CanvasAssetPreview | undefined }) {
  const sized = (media === "image" || media === "video") && !!last?.width && !!last.height;
  return (
    <Skeleton
      className={cx("w-full rounded-md", !sized && SHAPE[media])}
      style={sized ? { aspectRatio: clampedRatio(last.width, last.height) } : undefined}
    />
  );
}

/**
 * 生成节点卡片主体（spec §9.3 / §9.7）：有结果时以结果为主、提示词退成两行小字；运行中在结果区盖进度；
 * 失败说原因（上一份结果照常显示）；作品被删时占位说明。状态由卡片外框订阅后传进来（GenerateNodeFrame）。
 * 运行全部里等上游的不盖进度（整张画布同时转圈太吵，C24）：结果区与上一份结果照常，角标说「等待中」。
 */
export function GenerateBody({
  id,
  node,
  state,
  waitingUpstream,
}: {
  id: string;
  node: GenerateNode;
  state: CanvasNodeState | undefined;
  waitingUpstream?: boolean;
}) {
  const upstream = useCanvasDocument((s) => upstreamLabel(s.snapshot, id));
  // 模型名（视频带输入模式）；目录里找不到时不显示，视频只说输入模式（A-11）
  const modelName = useCardModelName(node);
  const modelLine = modelName ?? (node.type === "gen_video" ? MODE_LABEL[node.data.mode] : null);
  // 语音正文只有空白时当作没写（与浮层「实际会朗读的内容」同一判断：去掉首尾空白后为空）
  const voiceTextEmpty = node.type === "gen_voice" && !node.data.text.trim();
  const text = node.type === "gen_voice" ? (voiceTextEmpty ? "" : node.data.text) : node.data.prompt;
  // 提示词里的 @ 引用显示成标签（称呼按本节点当前的上游算）。选择器只返回字符串：别处写入只要称呼没变，这里不重渲染；
  // 没有标记时不算（大多数卡片）
  const piecesKey = useCanvasDocument((s) =>
    node.type !== "gen_voice" && node.data.prompt.includes("@[[")
      ? JSON.stringify(displayPieces(toDisplay(node.data.prompt, mentionLabelOf(s.snapshot, id))))
      : null,
  );
  const pieces = useMemo(() => (piecesKey ? (JSON.parse(piecesKey) as DisplayPiece[]) : null), [piecesKey]);
  // 语音节点自己没写正文时，朗读的就是按顺序连入的文字（与浮层「实际会朗读的内容」同口径）：列出来源，
  // 不说「还没有写要读的文字」。选择器只返回字符串，别处写入不改来源名时不重渲染
  const voiceSources = useCanvasDocument((s) =>
    voiceTextEmpty
      ? textOrderSources(s.snapshot, id)
          .map(({ source }) => `「${source.name}」`)
          .join("")
      : "",
  );
  // 刚成功、这次的结果还没随读回到达：缓存里的产出与「作品已删」都还是上一份的，不显示，放占位（按上一份的比例）
  const awaiting = isAwaitingOutput(state);
  const lastOutputId = state && !state.output_missing ? (state.output_asset_ids[0] ?? null) : null;
  const outputId = awaiting ? null : lastOutputId;
  const preview = useAssetPreview(lastOutputId);
  const elapsed = useElapsedSeconds(state?.status === "running" ? state.started_at : null);
  const media = OUTPUT[node.type];
  const busy = !waitingUpstream && (state?.status === "running" || state?.status === "waiting");
  const busyText = state?.status === "waiting" ? "排队中" : state?.started_at ? "生成中" : "准备中";
  // 占位与运行中同高：遮罩消失到出结果之间卡片不跳
  const busyMin = busy || awaiting ? BUSY_MIN[media] : null;
  const showResultArea = outputId !== null || busy || awaiting || !!state?.output_missing;
  const placeholder = voiceSources
    ? `朗读连入的文字：${voiceSources}`
    : node.type === "gen_voice"
      ? "还没有写要读的文字"
      : "还没有写提示词";
  return (
    <div className="space-y-2">
      {modelLine && (
        <span
          data-node-model={modelName ? "" : undefined}
          title={modelLine}
          className="flex w-fit max-w-full rounded-sm bg-surface-2 px-1.5 py-0.5 text-2xs text-fg-muted"
        >
          <span className="truncate">{modelLine}</span>
        </span>
      )}
      {showResultArea && (
        // 运行中要垫高时用网格：里面的结果 / 占位撑满整块，进度层下面没有空出来的一截
        <div data-node-result aria-busy={awaiting || undefined} className={cx("relative", busyMin && "grid", busyMin)}>
          {awaiting ? (
            <AwaitingPlaceholder media={media} last={preview} />
          ) : outputId !== null ? (
            preview?.available ? (
              // 多张结果（一次出几张图）在完整预览里左右翻
              <PreviewZoom assetId={outputId} siblings={state?.output_asset_ids} nodeId={id}>
                <MediaPreview preview={preview} media={media} degradeAtLowZoom />
              </PreviewZoom>
            ) : (
              <MediaPreview preview={preview} media={media} degradeAtLowZoom />
            )
          ) : state?.output_missing ? (
            <div
              className={cx(
                "flex items-center justify-center rounded-md border border-dashed border-border-strong px-3 text-center text-xs text-fg-subtle",
                SHAPE[media],
              )}
            >
              作品已删除或不可访问
            </div>
          ) : (
            <div className={cx("rounded-md bg-surface-2", SHAPE[media])} />
          )}
          {busy && (
            <div
              role="status"
              aria-label={busyText}
              // 实色半透明、不加模糊：平移画布时模糊每帧重算会掉帧（同 MediaPreview 的时长角标）
              className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-md bg-surface/85"
            >
              {state?.status === "running" && state.started_at ? (
                // 环下的秒数每秒都变：不进播报，读屏只读下面的状态字
                <div aria-hidden="true">
                  <MiniRing
                    progress={null}
                    elapsed={elapsed}
                    complete={false}
                    accent="spark"
                    expectedSeconds={EXPECTED_SECONDS[node.type]}
                    halo={false}
                  />
                </div>
              ) : (
                <span className="forge-dots text-spark-500" aria-hidden>
                  <span />
                  <span />
                  <span />
                </span>
              )}
              <span className="text-2xs text-fg-muted">{busyText}</span>
            </div>
          )}
        </div>
      )}
      {state?.status === "failed" && (
        <p role="alert" className="line-clamp-2 break-words text-xs text-error">
          {nodeErrorText(state.error)}
        </p>
      )}
      {text ? (
        <p
          data-node-prompt
          className={cx(
            "whitespace-pre-wrap break-words leading-relaxed",
            // 刚成功、结果还没到时与运行中一样：按上一份结果在不在
            lastOutputId !== null ? "line-clamp-2 text-xs text-fg-muted" : "line-clamp-3 text-sm text-fg",
          )}
        >
          {pieces
            ? pieces.map((piece, i) =>
                piece.mention ? (
                  <span
                    key={i}
                    data-mention
                    data-invalid={piece.mention === "invalid" || undefined}
                    className={cx(
                      "box-decoration-clone rounded-sm px-0.5 ring-1 ring-inset",
                      piece.mention === "invalid" ? "bg-error/15 ring-error/40" : "bg-spark-500/15 ring-spark-500/30",
                    )}
                  >
                    {piece.text}
                  </span>
                ) : (
                  <Fragment key={i}>{piece.text}</Fragment>
                ),
              )
            : text}
        </p>
      ) : (
        !showResultArea && (
          <p className={cx("line-clamp-2 break-words text-xs", voiceSources ? "text-fg-muted" : "text-fg-subtle")}>{placeholder}</p>
        )
      )}
      <p className="flex items-center gap-1.5 text-2xs">
        <Link2 size={11} strokeWidth={2} className="shrink-0 text-fg-subtle" aria-hidden />
        <span data-upstream className={cx("tabular", upstream ? "text-fg-muted" : "text-fg-subtle")}>
          {upstream || "还没有连入内容"}
        </span>
      </p>
    </div>
  );
}
