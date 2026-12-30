import type { AssetDownloadUrl, Generation, GenerationKind, ModelInfo } from "../../../../lib/types";

/** P0 行为冻结测试与参数组件测试共用的代表性模型（字段取自后端注册表，只保留前端读到的部分）。 */

export const IMAGE_GPT2: ModelInfo = {
  model_id: "gpt-image-2",
  kind: "text_to_image",
  provider_name: "ucloud_image",
  vendor: "openai",
  capability: "image",
  display_name: "GPT Image 2 (OpenAI)",
  description: "",
  supported_params: {
    size: ["1536x1024", "1024x1024"],
    quality: ["medium", "high"],
    output_format: ["png", "jpeg"],
    background: ["auto", "transparent"],
  },
  default_params: { size: "1536x1024", quality: "medium", output_format: "jpeg", background: "auto" },
  image_input_slots: [],
  prompt_max_length: 32000,
  negative_prompt_max_length: 4000,
};

export const IMAGE_GPT2_EDIT: ModelInfo = {
  ...IMAGE_GPT2,
  model_id: "gpt-image-2-edit",
  display_name: "GPT Image 2（带参考图）",
  supported_params: {
    size: ["1536x1024", "1024x1024"],
    quality: ["medium", "high"],
    background: ["auto", "transparent"],
  },
  default_params: { size: "1536x1024", quality: "medium", background: "auto" },
  image_input_slots: [
    { key: "images", label: "参考图", required: true, description: "要编辑的图片，可多张", max_count: 4 },
  ],
};

export const IMAGE_QWEN: ModelInfo = {
  model_id: "Qwen/Qwen-Image",
  kind: "text_to_image",
  provider_name: "ucloud_image",
  vendor: "alibaba",
  capability: "image",
  display_name: "通义千问图像（Qwen-Image）",
  description: "",
  supported_params: { size: ["1328x1328", "1664x928", "928x1664"] },
  default_params: { size: "1328x1328" },
  image_input_slots: [],
  supports_seed: true,
  seed_min: "0",
  seed_max: "2147483647",
  prompt_max_length: 2000,
  negative_prompt_max_length: 4000,
};

export const VIDEO_SEEDANCE_15: ModelInfo = {
  model_id: "doubao-seedance-1-5-pro-251215",
  kind: "text_to_video",
  provider_name: "ucloud_video",
  vendor: "bytedance",
  capability: "video",
  display_name: "豆包 Seedance 1.5 Pro",
  description: "",
  supported_params: {
    duration: [4, 5, 6, 7, 8, 9, 10, 11, 12],
    resolution: ["480p", "720p", "1080p"],
    ratio: ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
    generate_audio: [false, true],
    service_tier: ["default", "flex"],
    draft: [false, true],
  },
  default_params: {
    duration: 5,
    resolution: "720p",
    ratio: "adaptive",
    generate_audio: false,
    service_tier: "default",
    draft: false,
    watermark: false,
  },
  image_input_slots: [],
  supports_seed: true,
  seed_min: "0",
  seed_max: "2147483647",
  prompt_max_length: 2000,
  negative_prompt_max_length: 4000,
};

export const VIDEO_KLING_O3: ModelInfo = {
  model_id: "Kling-O3",
  kind: "text_to_video",
  provider_name: "ucloud_video",
  vendor: "kuaishou",
  capability: "video",
  display_name: "可灵 v3 Omni（多模态视频生成）",
  description: "",
  supported_params: {
    mode: ["pro", "std"],
    aspect_ratio: ["16:9", "9:16", "1:1"],
    duration: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    sound: ["off", "on"],
    refer_type: ["feature", "base"],
    keep_original_sound: ["no", "yes"],
  },
  default_params: {
    mode: "pro",
    aspect_ratio: "16:9",
    duration: 5,
    sound: "off",
    refer_type: "feature",
    keep_original_sound: "no",
    watermark_enabled: false,
  },
  image_input_slots: [
    { key: "image", label: "首帧", required: false, description: "视频开头那一帧；可选。", max_count: 1 },
    { key: "image_tail", label: "尾帧", required: false, description: "视频结尾那一帧；可选。", max_count: 1 },
    { key: "reference_image", label: "参考图", required: false, description: "风格 / 角色 / 场景参考图；多张并列。", max_count: 5 },
  ],
  video_input_slots: [
    { key: "reference_video", label: "参考视频", required: false, description: "一段 MP4/MOV，3–10 秒。", max_count: 1 },
  ],
  supports_negative_prompt: true,
  supports_multi_shot: true,
  prompt_max_length: 2500,
  negative_prompt_max_length: 2500,
};

export const VIDEO_VIDU_I2V: ModelInfo = {
  model_id: "Vidu/ImageToVideo",
  kind: "image_to_video",
  provider_name: "ucloud_video",
  vendor: "vidu",
  capability: "video",
  display_name: "Vidu 图生视频",
  description: "",
  supported_params: {
    vidu_model: ["viduq2-pro", "viduq2-turbo", "viduq2-pro-fast", "viduq3-pro"],
    duration: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    resolution: ["720p", "540p", "1080p"],
    bgm: [false, true],
    audio: [false, true],
  },
  default_params: { duration: 5, resolution: "720p", bgm: false, audio: false },
  image_input_slots: [
    {
      key: "image",
      label: "首帧",
      required: true,
      description: "视频起手帧；必传。",
      max_count: 1,
      min_aspect_ratio: 0.25,
      max_aspect_ratio: 4,
    },
  ],
  supports_seed: true,
  seed_min: "0",
  seed_max: "2147483647",
  prompt_max_length: 2000,
  negative_prompt_max_length: 4000,
};

export const VIDEO_WAN27_EDIT: ModelInfo = {
  model_id: "wan2.7-videoedit",
  kind: "image_to_video",
  provider_name: "ucloud_video",
  vendor: "alibaba",
  capability: "video",
  display_name: "万相 2.7 视频编辑",
  description: "",
  supported_params: {
    resolution: ["720P", "1080P"],
    audio_setting: ["origin", "auto"],
    watermark: [false, true],
  },
  default_params: { resolution: "720P", audio_setting: "origin", watermark: false },
  image_input_slots: [
    { key: "reference_image", label: "参考图", required: false, description: "想替换进视频的元素（如换装参考），可不传。", max_count: 4 },
  ],
  video_input_slots: [
    { key: "video", label: "待编辑视频", required: true, description: "选一段要修改的视频（2-10 秒，MP4 / MOV）。", max_count: 1 },
  ],
  supports_negative_prompt: true,
  supports_seed: true,
  seed_min: "0",
  seed_max: "2147483647",
  prompt_max_length: 5000,
  negative_prompt_max_length: 500,
};

export const TTS_MINIMAX: ModelInfo = {
  model_id: "speech-2.8-hd",
  kind: "text_to_speech",
  provider_name: "ucloud_speech",
  vendor: "minimax",
  capability: "audio",
  display_name: "MiniMax Speech 2.8 HD",
  description: "",
  supported_params: {},
  default_params: { speed: 1.0, vol: 1.0, pitch: 0, format: "mp3", sample_rate: 32000, bitrate: 128000 },
  image_input_slots: [],
  prompt_max_length: 10000,
  negative_prompt_max_length: 4000,
  tts: {
    voices: [
      { voice_id: "male-1", name: "沉稳男声", languages: ["zh"], gender: "male", description: "" },
      { voice_id: "female-1", name: "温柔女声", languages: ["zh"], gender: "female", description: "" },
    ],
    languages: ["Chinese", "English", "auto"],
    language_param: "language_boost",
    emotions: ["happy", "sad"],
    speed_range: [0.5, 2.0],
    vol_range: [0.1, 10.0],
    pitch_range: [-12, 12],
    formats: ["mp3", "wav"],
    sample_rates: [16000, 32000],
    bitrates: [64000, 128000],
    supports_pause_markup: true,
    interjections: ["laughs"],
    supports_pronunciation_dict: true,
    supports_voice_mix: true,
    supports_voice_modify: true,
    sound_effects: [
      { effect_id: "lab_reverb", name: "实验室混响" },
      { effect_id: "robotic", name: "电音" },
    ],
    supports_voice_clone: false,
    supports_emotion_control: false,
  },
};

export const TTS_INDEXTTS: ModelInfo = {
  model_id: "IndexTeam/IndexTTS-2",
  kind: "text_to_speech",
  provider_name: "ucloud_speech",
  vendor: "indextts",
  capability: "audio",
  display_name: "IndexTTS 2",
  description: "",
  supported_params: {},
  default_params: {},
  image_input_slots: [],
  prompt_max_length: 600,
  negative_prompt_max_length: 4000,
  tts: {
    voices: [
      { voice_id: "index-a", name: "音色 A", languages: ["zh"], gender: "female", description: "" },
      { voice_id: "index-b", name: "音色 B", languages: ["zh"], gender: "male", description: "" },
    ],
    languages: [],
    language_param: "",
    emotions: [],
    speed_range: [0.25, 4.0],
    vol_range: null,
    pitch_range: null,
    formats: [],
    sample_rates: [22050, 24000],
    bitrates: [],
    supports_pause_markup: false,
    interjections: [],
    supports_pronunciation_dict: false,
    supports_voice_mix: false,
    supports_voice_modify: false,
    sound_effects: [],
    supports_voice_clone: true,
    supports_emotion_control: true,
  },
};

export const TTS_QWEN: ModelInfo = {
  model_id: "qwen3-tts-flash",
  kind: "text_to_speech",
  provider_name: "ucloud_speech",
  vendor: "alibaba",
  capability: "audio",
  display_name: "通义千问 TTS Flash",
  description: "",
  supported_params: {},
  default_params: {},
  image_input_slots: [],
  prompt_max_length: 600,
  negative_prompt_max_length: 4000,
  tts: {
    voices: [
      { voice_id: "Cherry", name: "芊悦", languages: ["zh", "en"], gender: "female", description: "" },
      { voice_id: "Ethan", name: "晨煦", languages: ["zh", "en"], gender: "male", description: "" },
    ],
    languages: ["Auto", "Chinese", "English"],
    language_param: "language_type",
    emotions: [],
    speed_range: null,
    vol_range: null,
    pitch_range: null,
    formats: [],
    sample_rates: [],
    bitrates: [],
    supports_pause_markup: false,
    interjections: [],
    supports_pronunciation_dict: false,
    supports_voice_mix: false,
    supports_voice_modify: false,
    sound_effects: [],
    supports_voice_clone: false,
    supports_emotion_control: false,
  },
};

export function fakeGeneration(kind: GenerationKind, overrides: Partial<Generation> = {}): Generation {
  return {
    id: "g-freeze",
    user_id: "u-1",
    kind,
    model_id: "fake",
    status: "queued",
    prompt: "",
    params: {},
    input_asset_ids: [],
    output_asset_ids: [],
    error_code: null,
    error_message: null,
    queued_at: null,
    started_at: null,
    completed_at: null,
    created_at: "2026-09-28T00:00:00Z",
    ...overrides,
  };
}

/** getAssetDownloadUrl 的 mock 返回：id 以 vid 开头当视频，以 aud 开头当音频，其余当图片。 */
export function assetMeta(assetId: string): AssetDownloadUrl {
  if (assetId.startsWith("vid")) {
    return {
      download_url: `https://assets.example/${assetId}.mp4`,
      thumbnail_url: null,
      expires_in: 3600,
      kind: "video",
      mime_type: "video/mp4",
      size_bytes: 4096,
      width: 1280,
      height: 720,
      duration_seconds: 5,
    };
  }
  if (assetId.startsWith("aud")) {
    return {
      download_url: `https://assets.example/${assetId}.mp3`,
      thumbnail_url: null,
      expires_in: 3600,
      kind: "audio",
      mime_type: "audio/mpeg",
      size_bytes: 2048,
      width: null,
      height: null,
      duration_seconds: 6,
    };
  }
  return {
    download_url: `https://assets.example/${assetId}.png`,
    thumbnail_url: null,
    expires_in: 3600,
    kind: "image",
    mime_type: "image/png",
    size_bytes: 1024,
    width: 1024,
    height: 1024,
  };
}

export const QWEN3: ModelInfo = { ...IMAGE_QWEN, model_id: "qwen-image-3.0-edit", allows_image_only: true,
  max_output_images: 6, supports_negative_prompt: true, seed_min: "0", seed_max: "2147483647",
  image_input_slots: [{key:"reference_image",label:"参考图",required:true,description:"",max_count:3,max_bytes:10*1024*1024,allowed_mime_types:["image/png","image/jpeg","image/webp","image/bmp","image/gif","image/tiff"],min_width:384,min_height:384,max_width:2048,max_height:2048}],
  supported_params: { size: ["auto", "1024x1024"], n: [1,2,3,4,5,6], watermark: [false,true], prompt_extend: [true,false], prompt_extend_mode: ["direct","agent"], enable_thinking: [true,false] },
  default_params: { size: "auto", n: 1, watermark: false, prompt_extend: true, prompt_extend_mode: "direct", enable_thinking: true },
  image_size_policy: { presets: ["1024x1024"], dimension_separators: ["x","*"], min_pixels: 262144, max_pixels: 4194304, min_aspect_ratio: 0.125, max_aspect_ratio: 8 },
};
