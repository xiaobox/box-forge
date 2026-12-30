/**
 * Friendly Chinese labels for raw model parameter keys + their option values.
 *
 * The API returns params like `{n: 4, size: "1024x1024", quality: "high"}` —
 * these keys mean nothing to a non-engineering user. The UI consults this
 * dictionary to render `{张数: 4, 尺寸: 方形 1:1, 画质: 高清}` while the
 * backend payload is unchanged (raw values still get sent).
 *
 * Anything not in the dictionary falls through to the original key/value, so
 * adding a new model with new params won't break the form — just looks raw.
 */

import { getKlingVoiceName } from "./klingVoices";

export const TRANSPARENT_BACKGROUND_HINT = "透明背景需使用 PNG";

interface ParamMeta {
  /** Section label shown to users (replaces raw key). */
  label: string;
  /** Optional short hint shown next to / below the label. */
  hint?: string;
  /** Map raw option values to friendly chip labels. */
  options?: Record<string, string>;
}

export const PARAM_META: Record<string, ParamMeta> = {
  n: {
    label: "张数",
    hint: "一次锻造几张",
  },
  num_images: {
    label: "张数",
    hint: "一次锻造几张",
  },
  count: {
    label: "数量",
  },
  size: {
    label: "尺寸",
    options: {
      auto: "自动推荐",
      "512x512": "小方图 1:1",
      "768x768": "中方图 1:1",
      "1024x1024": "方形 1:1",
      "1024x1536": "竖图 2:3",
      "1024x1792": "竖图 9:16",
      "1536x1024": "横图 3:2",
      "1792x1024": "横图 16:9",
      "1536x2048": "竖图 3:4",
      "2048x1536": "横图 4:3",
      "2048x2048": "高清方图",
      // gpt-image-2 旗舰新增（2026-05-25）：精确 16:9 / 9:16，label 把比例放最前
      // 一眼识别，避免落到 fallbackSizeLabel("横屏 2048×1152") 把比例藏在尾巴里。
      "2048x1152": "横屏 16:9",
      "2160x3840": "竖屏 9:16",
      // GPT Image 2.5（2026-09-16）新增 2K / 4K 横屏，比例与 2048x1152 同为 16:9，前缀标清晰度档位区分
      "2560x1440": "2K 横屏 16:9",
      "3840x2160": "4K 横屏 16:9",
      "1280x720": "横屏 720p",
      "720x1280": "竖屏 720p",
      "1920x1080": "横屏 1080p",
      "1080x1920": "竖屏 1080p",
    },
  },
  // resolution 字典里的 key 全部小写 p；getOptionLabel 会先 lowercase 再查，
  // 兼容 Hailuo / Wan 等暴露成 "720P" "768P" 的大写写法（曾经全员漏翻）。
  resolution: {
    label: "清晰度",
    options: {
      "360p": "标清 360p",
      "480p": "标清 480p",
      "540p": "标清 540p",
      "720p": "高清 720p",
      "768p": "高清 768p",
      "1080p": "全高清 1080p",
      "2k": "2K 超清",
      "4k": "4K 超清",
    },
  },
  quality: {
    label: "画质",
    options: {
      low: "标准",
      medium: "精细",
      high: "高清",
      xhigh: "超清",
      max: "极致",
      auto: "自动",
      standard: "标准",
      hd: "高清",
    },
  },
  aspect_ratio: {
    label: "画幅",
    options: {
      "1:1": "方形 1:1",
      "16:9": "横屏 16:9",
      "9:16": "竖屏 9:16",
      "4:3": "标屏 4:3",
      "3:4": "竖标 3:4",
      "21:9": "宽银幕 21:9",
      "9:21": "竖银幕 9:21",
      "2.39:1": "电影宽幕",
      "3:2": "横图 3:2",
      "2:3": "竖图 2:3",
      "4:5": "竖图 4:5",
      "5:4": "横图 5:4",
    },
  },
  ratio: {
    label: "画幅",
    options: {
      "1:1": "方形 1:1",
      "16:9": "横屏 16:9",
      "9:16": "竖屏 9:16",
      "4:3": "标屏 4:3",
      "3:4": "竖标 3:4",
      "21:9": "宽银幕 21:9",
      adaptive: "智能匹配",
    },
  },
  // duration / duration_seconds 的「N 秒」由 getOptionLabel 的整数 fallback 处理；
  // 不在 options 里硬编码字典，避免新 model 引入新秒数时漏翻（曾经 7/9/11/13/14
  // fallthrough 成 raw 数字，Vidu 1-10 / Omni 3-15 都中招）。
  duration: {
    label: "时长",
  },
  duration_seconds: {
    label: "时长",
  },
  fps: {
    label: "帧率",
    options: {
      "24": "电影感 24fps",
      "30": "流畅 30fps",
      "60": "丝滑 60fps",
    },
  },
  seed: {
    label: "随机种子",
    hint: "相同种子可复现",
  },
  style: {
    label: "风格",
    options: {
      natural: "自然",
      vivid: "鲜明",
      anime: "动漫",
      realistic: "写实",
      cinematic: "电影感",
      "3d": "三维",
      illustration: "插画",
      photo: "摄影",
    },
  },
  guidance_scale: {
    label: "提示词跟随度",
    hint: "越高越贴合提示词",
  },
  cfg_scale: {
    label: "引导强度",
    hint: "越高越贴合提示词",
  },
  steps: {
    label: "采样步数",
  },
  audio_enabled: {
    label: "音轨",
    options: {
      true: "开启",
      false: "关闭",
      "1": "开启",
      "0": "关闭",
    },
  },
  with_audio: {
    label: "音轨",
    options: { true: "开启", false: "关闭" },
  },
  watermark: {
    label: "水印",
    options: { true: "开启", false: "关闭", "1": "开启", "0": "关闭" },
  },
  // wan2.7-videoedit（2026-07-24 WS-C）
  audio_setting: {
    label: "声音处理",
    hint: "保留原声不改动，或让模型按描述智能重配",
    options: { origin: "保留原声", auto: "智能重配" },
  },
  motion: {
    label: "运动幅度",
    options: { low: "克制", medium: "适中", high: "强烈" },
  },
  motion_strength: {
    label: "运动幅度",
    options: { low: "克制", medium: "适中", high: "强烈" },
  },
  output_format: {
    label: "格式",
    options: {
      png: "PNG",
      jpg: "JPG",
      jpeg: "JPEG",
      webp: "WebP",
    },
  },
  background: {
    label: "背景",
    hint: TRANSPARENT_BACKGROUND_HINT,
    options: { auto: "默认", transparent: "透明" },
  },
  imageSize: {
    label: "分辨率",
    options: {
      "512": "0.5K 极速",
      "1K": "1K 标清",
      "2K": "2K 高清",
      "4K": "4K 超清",
    },
  },
  strength: {
    label: "改图强度",
    hint: "0=保留原图，1=完全重绘",
  },
  negative_prompt: {
    label: "反向提示",
    hint: "不希望出现的内容",
  },
  safety_tolerance: {
    label: "安全等级",
    hint: "1=最严，6=最宽松",
    options: {
      "1": "1 最严",
      "2": "2",
      "3": "3",
      "4": "4",
      "5": "5",
      "6": "6 最宽松",
    },
  },
  width: {
    label: "宽度",
    hint: "像素，32 倍数",
  },
  height: {
    label: "高度",
    hint: "像素，32 倍数",
  },
  prompt_upsampling: {
    label: "提示扩写",
    options: { true: "开启", false: "关闭" },
  },
  thinking_mode: {
    label: "深度思考",
    options: { true: "开启", false: "关闭" },
  },
  enable_sequential: {
    label: "组图模式",
    hint: "开启后单次出多张连贯组图",
    options: { true: "开启", false: "关闭" },
  },
  draft: {
    label: "样片模式",
    hint: "快速预览（480p、成本低）；开启后服务等级强制即时",
    options: { true: "开启", false: "关闭" },
  },
  output_compression: {
    label: "压缩",
    hint: "PNG/JPG 压缩比",
  },
  camera_fixed: {
    label: "镜头锁定",
    options: { true: "锁定", false: "动态" },
  },
  mode: {
    label: "档位",
    options: { std: "标准", pro: "专业" },
  },
  sound: {
    label: "音轨",
    options: { on: "开启", off: "关闭" },
  },
  generate_audio: {
    label: "音轨",
    options: { true: "开启", false: "关闭" },
  },
  vidu_model: {
    label: "模型版本",
  },
  movement_amplitude: {
    label: "运镜幅度",
    options: {
      auto: "自动",
      small: "轻微",
      medium: "适中",
      large: "强烈",
    },
  },
  service_tier: {
    label: "服务等级",
    hint: "即时出片；离线更便宜。样片模式开启时只能选即时",
    options: { default: "即时", flex: "离线" },
  },
  prompt_optimizer: {
    label: "提示优化",
    hint: "海螺：自动重写提示词提升效果，会增加耗时",
    options: { true: "开启", false: "关闭" },
  },
  // Kling-O3 video toggle (spec 2026-05-26 §6.2)
  // 不设 hint:chip label "风格参考"/"待编辑" / "去掉"/"保留" 已自解释,
  // ParamChipGroup w-20 label 列放长 hint 会被压成"参考：保留概念自/由重画；待编辑：/"
  // 这种碎行,视觉上跟右侧 chip 完全分离,不如直接靠 chip label 表达。
  refer_type: {
    label: "参考类型",
    options: { feature: "风格参考", base: "待编辑" },
  },
  keep_original_sound: {
    label: "保留原声",
    options: { yes: "保留", no: "去掉" },
  },
  // 注:watermark_enabled 故意不在 dict — Kling-O3 builder 强发 false,UI 不暴露 chip
  // (spec 2026-05-26 P0 audit:内部团队默认无水印,不让用户操心)。
  // Vidu T2V/I2V (2026-05-27 doc audit 新增)
  bgm: {
    label: "背景音乐",
    hint: "默认无音视频；开启后由模型决定",
    options: { true: "开启", false: "关闭" },
  },
  // audio 键 Vidu 与万相 3.0 共用；hint 保持模型中性（q3-pro「恒开不可关」由
  // PromptForm 的 chip 禁用态表达，不写进面向全部模型的词条）
  audio: {
    label: "音视频直出",
    hint: "开启后输出自带声音",
    options: { true: "开启", false: "关闭" },
  },
  lip_sync_mode: {
    label: "驱动方式",
    hint: "文本 / 音频二选一",
    options: { text: "文本", audio: "音频" },
  },
  audio_source: {
    label: "声音来源",
    options: { upload: "上传音频", tts: "文字转语音" },
  },
  tts_text: {
    label: "口播文案",
  },
  voice_id: {
    label: "音色",
  },
  voice_language: {
    label: "语种",
    options: { zh: "中文", en: "英文" },
  },
  voice_speed: {
    label: "语速",
  },
  speed: {
    label: "语速",
    hint: "0.5 最慢，2 最快",
  },
  volume: {
    label: "音量",
    hint: "0 为正常音量",
  },
  // Wan 2.6 T2V (2026-05-27 doc audit 新增)
  prompt_extend_mode: { label: "扩写方式", options: { direct: "直接扩写", agent: "智能规划" } },
  enable_thinking: { label: "深度思考", options: { true: "开启", false: "关闭" } },
  prompt_extend: {
    label: "智能改写",
    hint: "对短提示词提升明显，会增加耗时",
    options: { true: "开启", false: "关闭" },
  },
  shot_type: {
    label: "镜头模式",
    hint: "仅在「智能改写」开启时生效",
    options: { single: "单镜头", multi: "多镜头" },
  },
  // 语音生成（TTS，2026-07-02）
  format: {
    label: "格式",
    options: { mp3: "MP3", wav: "WAV", flac: "FLAC" },
  },
  sample_rate: {
    label: "采样率",
    options: {
      "8000": "8kHz",
      "16000": "16kHz",
      "22050": "22.05kHz",
      "24000": "24kHz",
      "32000": "32kHz",
      "44100": "44.1kHz",
      "48000": "48kHz",
    },
  },
  bitrate: {
    label: "比特率",
    hint: "仅 MP3 生效",
    options: {
      "32000": "32kbps",
      "64000": "64kbps",
      "128000": "128kbps",
      "256000": "256kbps",
    },
  },
  vol: {
    label: "音量",
    hint: "0.1 最轻，10 最响",
  },
  pitch: {
    label: "语调",
    hint: "负值更低沉，正值更尖细",
  },
  gain: {
    label: "增益",
    hint: "音量放大倍数",
  },
  interval_silence: {
    label: "句间停顿",
    hint: "毫秒",
  },
  max_text_tokens_per_sentence: {
    label: "切分阈值",
    hint: "单句最多包含的字符数",
  },
  emo_weight: {
    label: "情绪权重",
  },
  voice_modify_sound_effects: {
    label: "声音效果器",
    options: {
      spacious_echo: "空旷回音",
      auditorium_echo: "礼堂广播",
      lofi_telephone: "电话失真",
      robotic: "电音",
    },
  },
};

/** Shape inferred from a "WIDTHxHEIGHT" string. */
function inferShape(w: number, h: number): string {
  if (w === h) return "方形";
  const r = w / h;
  if (r >= 2) return "宽幕";
  if (r >= 1.6) return "横屏";
  if (r >= 1.15) return "横图";
  if (r >= 0.85) return "近方";
  if (r >= 0.6) return "竖图";
  return "竖屏";
}

/** Best-effort fallback for "1280x720"-style values when not in PARAM_META. */
function fallbackSizeLabel(raw: string): string {
  const m = raw.match(/^(\d+)\s*[xX×*]\s*(\d+)$/);
  if (!m) return raw;
  const w = Number(m[1]);
  const h = Number(m[2]);
  return `${inferShape(w, h)} ${w}×${h}`;
}

/** Returns Chinese label for a raw param key (e.g. "n" → "张数"). Falls back to raw. */
export function getParamLabel(rawKey: string): string {
  return PARAM_META[rawKey]?.label ?? rawKey;
}

/** Returns optional one-line hint for a param key. */
export function getParamHint(rawKey: string): string | undefined {
  return PARAM_META[rawKey]?.hint;
}

/**
 * Returns a friendly chip label for an option value.
 * - If a static mapping exists in PARAM_META, use it.
 * - Else, for size-like keys ("size", "resolution"), try the WxH fallback.
 * - Else, return the raw value.
 */
export function getOptionLabel(rawKey: string, value: string | number | boolean): string {
  const stringified = String(value);
  const meta = PARAM_META[rawKey];
  if (meta?.options) {
    if (stringified in meta.options) return meta.options[stringified];
    // case-insensitive fallback：Hailuo/Wan 把 resolution 写成 "720P" 大写 P，
    // 但字典 key 是小写 "720p"。降级查一次小写形，避免漏翻。
    const lower = stringified.toLowerCase();
    if (lower !== stringified && lower in meta.options) {
      return meta.options[lower];
    }
  }
  if (rawKey === "size") {
    return fallbackSizeLabel(stringified);
  }
  if (rawKey === "duration" || rawKey === "duration_seconds") {
    if (/^\d+$/.test(stringified)) return `${stringified} 秒`;
  }
  if (rawKey === "voice_id") {
    return getKlingVoiceName(stringified) ?? stringified;
  }
  if (rawKey === "voice_speed") {
    const n = Number(stringified);
    if (Number.isFinite(n)) {
      return `${Number.isInteger(n) ? n.toFixed(1) : String(n)}x`;
    }
  }
  return stringified;
}
