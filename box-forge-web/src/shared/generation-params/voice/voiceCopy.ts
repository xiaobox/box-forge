/** 中文情绪标签映射（brief 表 + 契约 §4.2）。未命中原样显示，不阻塞新情绪上线。 */
export const EMOTION_ZH_MAP: Record<string, string> = {
  happy: "高兴",
  sad: "悲伤",
  angry: "愤怒",
  fearful: "害怕",
  disgusted: "厌恶",
  surprised: "惊讶",
  calm: "中性",
  fluent: "生动",
  whisper: "低语",
};

export const CLONE_AUDIO_ACCEPT = "audio/wav,audio/x-wav,audio/mpeg,audio/mp3,.wav,.mp3";
export const CLONE_AUDIO_HELP = "点击 / 拖拽上传参考音频（MP3/WAV · 5-30 秒 · ≤20MB）";
export const EMO_AUDIO_HELP = "上传一段能代表目标情绪的参考音频（MP3/WAV · ≤20MB）";

export const EMO_CONTROL_LABELS: Record<number, string> = {
  0: "无",
  1: "参考音频",
  2: "情绪向量",
  3: "文字描述",
};
