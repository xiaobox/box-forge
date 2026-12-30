import { ChevronDown, ChevronUp } from "lucide-react";
import { useId, useState } from "react";

interface Props {
  text: string;
  collapsedLines?: 2 | 3 | 4 | 5 | 6;
  expandThreshold?: number;
  className?: string;
  textClassName?: string;
  expandedMaxHeightClass?: string;
  expandLabel?: string;
  collapseLabel?: string;
}

const CLAMP_CLASS: Record<NonNullable<Props["collapsedLines"]>, string> = {
  2: "line-clamp-2",
  3: "line-clamp-3",
  4: "line-clamp-4",
  5: "line-clamp-5",
  6: "line-clamp-6",
};

export function canExpandText(
  text: string,
  collapsedLines: NonNullable<Props["collapsedLines"]> = 4,
  expandThreshold = 160,
): boolean {
  const lineCount = text.split(/\r\n|\r|\n/).length;
  return text.length > expandThreshold || lineCount > collapsedLines;
}

export function ExpandableText({
  text,
  collapsedLines = 4,
  expandThreshold = 160,
  className,
  textClassName,
  expandedMaxHeightClass,
  expandLabel = "展开",
  collapseLabel = "收起",
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const textId = useId();
  const canExpand = canExpandText(text, collapsedLines, expandThreshold);
  const expandedScrollClass = expandedMaxHeightClass
    ? `${expandedMaxHeightClass} overflow-y-auto pr-1`
    : "";
  const bodyClass = [
    "whitespace-pre-wrap break-words",
    textClassName,
    canExpand && !expanded ? CLAMP_CLASS[collapsedLines] : "",
    expanded ? expandedScrollClass : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={className}>
      <p id={textId} className={bodyClass}>
        {text}
      </p>
      {canExpand && (
        <button
          type="button"
          aria-controls={textId}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="mt-2 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-2xs font-medium text-ember-text transition-colors duration-instant hover:bg-ember-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
        >
          {expanded ? (
            <ChevronUp size={12} strokeWidth={1.75} />
          ) : (
            <ChevronDown size={12} strokeWidth={1.75} />
          )}
          {expanded ? collapseLabel : expandLabel}
        </button>
      )}
    </div>
  );
}
