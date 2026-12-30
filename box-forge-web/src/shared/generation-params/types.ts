import type { ModelInfo, MultiPromptRow } from "../../lib/types";
import type { ParamRecord } from "../hooks/generationFormState";

export type { ParamRecord };

/** page = 生成页（DOM 与抽取前逐字一致）；compact = 画布就近浮层。 */
export type ParamsVariant = "page" | "compact";

export interface ImageParamsValue {
  params: ParamRecord;
  /** 十进制字符串（int64 不经过 Number）；空串 = 不传，上游随机。 */
  seed: string;
}

export interface MultiShotState {
  show: boolean;
  enabled: boolean;
  shots: MultiPromptRow[];
}

export interface VideoParamsValue {
  params: ParamRecord;
  seed: string;
  negativePrompt: string;
  multiShot: MultiShotState;
  /** 只读上下文，只按真假判断：生成页 = 当前绑定的参考 / 待编辑视频的素材 id；画布 = 当前模式下参考视频位或
   *  编辑视频位上有没有视频（画布传一个非空占位串即可，参数组件不读它的值）。决定 Kling 保留原声开关是否出现、
   *  哪些 chip 隐藏（与 buildVideoRequest 同源）；参数组件从不修改它。 */
  videoAssetId: string | null;
}

export type TtsVoiceMode = "preset" | "clone";

export interface TimberWeight {
  voice_id: string;
  weight: number;
}

export interface VoiceParamsValue {
  params: ParamRecord;
  voiceMode: TtsVoiceMode;
  emoVec: number[];
  timberWeights: TimberWeight[];
  pronunciationTones: string[];
  speakerAssetId: string | null;
  emoAssetId: string | null;
}

/** 受控参数组件的公共 props。一次用户操作只调用一次 onChange，传完整的下一个 value。 */
export interface ParamsComponentProps<V> {
  model: ModelInfo;
  value: V;
  onChange: (next: V) => void;
  variant: ParamsVariant;
}
