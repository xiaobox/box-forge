import { Image as ImageIcon, Type } from "lucide-react";
import { cx } from "../../../shared/components/forge/utils";
import { useCanvasEditor } from "../editor/CanvasEditorContext";
import { useRefAsset, useSourceText } from "../hooks/useSourceValue";
import type { MentionCandidate } from "../lib/mentions";
import { useAssetPreview } from "../nodes/assetPreviewsContext";

type TextCandidate = Extract<MentionCandidate, { kind: "text" }>;
type ImageCandidate = Extract<MentionCandidate, { kind: "image" }>;

function TextDetail({ candidate }: { candidate: TextCandidate }) {
  const { canvasId } = useCanvasEditor();
  const { text } = useSourceText(canvasId, candidate.sourceId, candidate.source);
  return <span className="block truncate text-2xs text-fg-subtle">{text || "还没有内容"}</span>;
}

function ImageThumb({ candidate }: { candidate: ImageCandidate }) {
  const { canvasId } = useCanvasEditor();
  const preview = useAssetPreview(useRefAsset(canvasId, candidate.ref));
  // 上传的图片没有卡片图 / 缩略图，只给原图地址
  const src = preview?.thumb_url ?? preview?.card_url ?? (preview?.media === "image" ? preview.media_url : null) ?? null;
  return src ? (
    <img src={src} alt="" className="h-8 w-8 shrink-0 rounded-sm object-cover" />
  ) : (
    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-surface-2 text-fg-subtle">
      <ImageIcon size={14} aria-hidden />
    </span>
  );
}

interface Props {
  id: string;
  candidates: MentionCandidate[];
  query: string;
  active: number;
  onChoose: (candidate: MentionCandidate) => void;
  onHover: (index: number) => void;
}

/** @ 候选：上游文字（带摘录）在前、图片（带缩略图）在后；点选时不抢文本框的焦点。 */
export function MentionMenu({ id, candidates, query, active, onChoose, onHover }: Props) {
  if (candidates.length === 0) {
    return <p className="px-3 py-2 text-xs text-fg-subtle">没有叫「{query}」的上游</p>;
  }
  return (
    <div id={id} role="listbox" aria-label="可引用的上游" className="py-1">
      {candidates.map((candidate, index) => (
        <div
          key={`${candidate.target.kind}:${candidate.target.id}`}
          id={`${id}-${index}`}
          role="option"
          aria-selected={index === active}
          data-mention-label={candidate.label}
          onMouseDown={(event) => event.preventDefault()}
          onMouseEnter={() => onHover(index)}
          onClick={() => onChoose(candidate)}
          className={cx(
            "flex cursor-pointer items-center gap-2 px-3 py-1.5",
            index === active ? "bg-surface-2 text-fg" : "text-fg-muted",
          )}
        >
          {candidate.kind === "image" ? (
            <ImageThumb candidate={candidate} />
          ) : (
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-surface-2 text-fg-subtle">
              <Type size={14} aria-hidden />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{candidate.label}</span>
            {candidate.kind === "text" ? (
              <TextDetail candidate={candidate} />
            ) : (
              <span className="block truncate text-2xs text-fg-subtle">{candidate.source?.name ?? "本机附件"}</span>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}
