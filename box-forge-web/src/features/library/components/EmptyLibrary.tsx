import { Link } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { Button, buttonClassName } from "../../../shared/components/forge";
import { BoxMascot } from "../../../shared/loading";
import type { KindFilter, SourceFilter } from "./LibraryFilters";

const creationByKind: Record<KindFilter, { to: string; label: string; name: string }> = {
  all: { to: "/", label: "开始创作", name: "" },
  image: { to: "/t2i", label: "去图片生成", name: "图像" },
  video: { to: "/t2v", label: "去视频生成", name: "视频" },
  digital_human: { to: "/avatar", label: "去数字人", name: "数字人" },
  audio: { to: "/tts", label: "去语音生成", name: "语音" },
  text: { to: "/canvas", label: "去画布创作", name: "文本" },
};

export function EmptyLibrary({
  hasAnyData,
  hasOtherFilters = false,
  kindFilter = "all",
  sourceFilter = "all",
  onResetFilters,
}: {
  hasAnyData: boolean;
  hasOtherFilters?: boolean;
  kindFilter?: KindFilter;
  sourceFilter?: SourceFilter;
  onResetFilters: () => void;
}) {
  const selected = creationByKind[kindFilter];
  const otherFiltered = hasAnyData || hasOtherFilters;
  const filteredEmpty = otherFiltered || kindFilter !== "all" || sourceFilter !== "all";
  const canvasContext = sourceFilter === "canvas" || kindFilter === "text";
  const unsupportedCanvasKind = sourceFilter === "canvas" && kindFilter === "digital_human";
  const creation = unsupportedCanvasKind ? null : canvasContext
    ? { to: "/canvas", label: "去画布创作" }
    : selected;
  const title = otherFiltered || unsupportedCanvasKind ? "没有符合筛选条件的作品"
    : sourceFilter === "canvas" ? `暂无画布${selected.name}作品`
      : kindFilter === "all" ? "还没有作品" : `还没有${selected.name}作品`;
  let description = filteredEmpty
    ? "调整筛选条件，或前往首页开始创作。"
    : "选择一种创作方式，完成的作品会显示在这里。";
  if (kindFilter !== "all") description = otherFiltered
    ? `调整筛选条件，或生成新的${selected.name}作品。`
    : `生成的${selected.name}作品会显示在这里。`;
  if (canvasContext) description = kindFilter === "text"
    ? otherFiltered ? "调整筛选条件，或在画布中生成文本作品。" : "在画布中生成文本作品，完成后会显示在这里。"
    : otherFiltered ? "调整筛选条件，或前往画布创作。" : "在画布中生成的作品会显示在这里。";
  if (unsupportedCanvasKind) description = "画布暂不生成数字人作品，请调整筛选条件。";
  return (
    <div className="relative overflow-hidden rounded-2xl border border-dashed border-fg-subtle/15 bg-surface/30 px-6 py-20 text-center backdrop-blur-md">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 anvil-grain opacity-30"
        style={{ backgroundColor: "transparent" }}
      />
      <BoxMascot size={56} className="mx-auto" />
      <p className="mt-5 font-display text-2xl font-bold tracking-tight text-fg">
        {title}
      </p>
      <p className="mt-2 text-sm text-fg-muted">
        {description}
      </p>
      <div className="mt-6 inline-flex flex-wrap items-center justify-center gap-2">
        {filteredEmpty && (
          <Button variant="anvil" onClick={onResetFilters}>
            清空筛选
          </Button>
        )}
        {creation && <Link to={creation.to} className={buttonClassName({ variant: "forge" })}>
          <Sparkles size={14} strokeWidth={1.75} />
          {creation.label}
        </Link>}
      </div>
    </div>
  );
}
