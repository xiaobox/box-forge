import { X, WandSparkles } from "lucide-react";
import type { ReuseAdjustment } from "../../../lib/types";

interface Props {
  adjustments: ReuseAdjustment[];
  onDismiss: () => void;
}

function describeAdjustment(a: ReuseAdjustment): string {
  switch (a.kind) {
    case "model":
      return `模型 ${a.original} 已下线 → 改用 ${a.fallback}`;
    case "param":
      return `${a.key} ${a.original} → ${a.fallback}（已不支持）`;
    case "asset":
      // slotIndex -1 = 参考图槽之外的素材（参考视频 / 音频 asset），没有槽序号语义
      return a.slotIndex >= 0
        ? `第 ${a.slotIndex + 1} 张参考图已删除，请重新上传`
        : "引用的视频 / 音频素材已删除，请重新选择";
    case "kind_mismatch":
      return `这条作品是 ${a.original}，与当前页面 ${a.pageKind} 不匹配，已忽略复用`;
    case "model_filtered":
      return `模型 ${a.original} 不在「只看支持参考图」筛选内，已保留当前选择；关闭筛选后可重新复用`;
    case "tts_clone_audio_lost":
      return "参考音频已被删除，已切回内置音色";
    case "ref_media_dropped":
      return a.media === "video"
        ? "这条作品的参考视频是旧的链接形式，无法带回，请重新从作品库选择或上传"
        : "这条作品的参考音频是旧的链接形式，无法带回，请重新从作品库选择或上传";
  }
}

export function ReuseAdjustments({ adjustments, onDismiss }: Props) {
  if (adjustments.length === 0) return null;
  const isMismatch = adjustments.some(
    (a) => a.kind === "kind_mismatch" || a.kind === "model_filtered",
  );
  return (
    <div
      role="status"
      className={
        "flex items-start gap-2 rounded-md border px-3 py-2 text-[12px] " +
        (isMismatch
          ? "border-error/40 bg-error/10 text-error"
          : "border-warning/40 bg-warning/10 text-warning")
      }
    >
      <WandSparkles size={14} strokeWidth={1.75} className="mt-0.5 shrink-0" />
      <div className="flex-1">
        <p className="font-medium">
          {isMismatch ? "复用失败" : `已复用，${adjustments.length} 处自动调整`}
        </p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 leading-relaxed">
          {adjustments.map((a, i) => (
            <li key={i}>{describeAdjustment(a)}</li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        aria-label="关闭提示"
        onClick={onDismiss}
        className="shrink-0 rounded p-1 transition-colors duration-instant hover:bg-bg/30"
      >
        <X size={12} strokeWidth={1.75} />
      </button>
    </div>
  );
}
