import { referenceVideoMinPixels } from "../lib/referenceVideoConstraints";
import { ChevronDown, Plus } from "lucide-react";
import { SectionLabel } from "../../../shared/components/forge";
import { InputAudioPicker } from "../../image-to-video/components/InputAudioPicker";
import { InputVideoPicker } from "../../image-to-video/components/InputVideoPicker";

/**
 * reference media —— 支持参考视频/音频的模型才出（isRefMediaUrlCompat：
 * Seedance 2.0 t2v/r2v + MiniMax-H3-R2V）。
 * 默认收起：绝大多数请求不需要；点开才出视频 / 音频 asset picker
 * （上传 + 从作品中选，2026-08-06 起替代原 URL 粘贴输入框——用户反馈选素材
 * 必须走作品库 / 上传组件，不手抄链接）。
 * 选中的 asset 在 submit 时解析成新鲜 presigned URL 写 reference_*_url，
 * worker 侧再改写为上游可回拉的对象存储公网直链。
 */
interface Props {
  modelId?: string;
  show: boolean;
  setShow: (v: boolean) => void;
  videoAssetId: string | null;
  onVideoChange: (assetId: string | null) => void;
  audioAssetId: string | null;
  onAudioChange: (assetId: string | null) => void;
  /** 段落编号；showSlotPickers 时是 05，否则 04。父组件计算后传入。 */
  sectionIndex: string;
}

export function ReferenceMediaSection({
  modelId,
  show,
  setShow,
  videoAssetId,
  onVideoChange,
  audioAssetId,
  onAudioChange,
  sectionIndex,
}: Props) {
  if (!show) {
    return (
      <button
        type="button"
        onClick={() => setShow(true)}
        className={
          "inline-flex items-center gap-1.5 self-start rounded-full border " +
          "border-border/60 bg-surface-2/30 px-3 py-1.5 text-2xs text-fg-muted " +
          "transition-colors duration-instant hover:border-ember-500/40 " +
          "hover:bg-ember-500/[0.08] hover:text-ember-text"
        }
        title="当前模型支持参考视频/音频，用来复刻风格、节奏或音色"
      >
        <Plus size={11} strokeWidth={2} />
        添加参考视频 / 音频
        <span className="text-fg-subtle/70">·</span>
        <span className="text-fg-subtle/80">可选</span>
      </button>
    );
  }
  return (
    <section>
      <div className="flex items-center justify-between gap-2">
        <SectionLabel index={sectionIndex} label="参考视频 / 音频 · reference media" />
        <button
          type="button"
          onClick={() => setShow(false)}
          className={
            "inline-flex items-center gap-1 rounded-full border border-border/60 " +
            "bg-surface-2/40 px-2.5 py-1 text-[10px] text-fg-muted " +
            "transition-colors duration-instant hover:border-ember-500/40 " +
            "hover:bg-ember-500/[0.08] hover:text-ember-text"
          }
          title="收起后这两个素材不会被使用"
        >
          <ChevronDown size={11} strokeWidth={2} className="rotate-180" />
          收起
        </button>
      </div>
      <p className="mt-2 text-2xs text-fg-subtle">
        可选。上传或从作品库挑一段视频 / 音频，模型会参考它的画面风格、动作节奏或音色；留空就不使用。
      </p>
      <div className="mt-3 flex flex-col gap-4">
        <InputVideoPicker
          key={modelId}
          selectedAssetId={videoAssetId}
          onChange={onVideoChange}
          slot={{
            label: "参考视频",
            required: false,
            min_pixels: referenceVideoMinPixels(modelId),
            description: referenceVideoMinPixels(modelId)
              ? "参考视频总像素（宽×高）须 ≥ 407696，例如 480×854；输出分辨率不会改变参考视频尺寸。"
              : "复刻整体风格或动作节奏；单段 2 - 15 秒效果最好。",
          }}
        />
        <div className="flex flex-col gap-1">
          <span className="text-2xs text-fg-muted">参考音频</span>
          <span className="text-[10px] leading-snug text-fg-subtle">
            参考音频需 2-15 秒且 ≤15 MB；语音生成模块的作品也能直接选。
          </span>
          <div className="mt-1">
            <InputAudioPicker
              selectedAssetId={audioAssetId}
              onChange={onAudioChange}
              enableGeneratedAudioPick
              candidateConstraints={{
                maxBytes: 15 * 1024 * 1024,
                minDurationSeconds: 2,
                maxDurationSeconds: 15,
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
