type Stage = "queued" | "early" | "mid" | "late";

const DEFAULT: Record<Stage, string> = {
  queued: "排队中…",
  early: "调度模型 · 预热中",
  mid: "渲染中…",
  late: "上色 · 编码",
};

const PROVIDERS: Record<string, Record<Stage, string>> = {
  google_veo: {
    queued: "等候摄影机就位",
    early: "镜头入场 · 取景",
    mid: "正在拍摄…",
    late: "调色 · 输出",
  },
  openai_sora: {
    queued: "等候导演就位",
    early: "灯光准备 · 第一卷胶片",
    mid: "拍摄 + 剪辑中…",
    late: "后期 · 编码",
  },
  kling: {
    queued: "队列编排中",
    early: "镜头预热 · 主镜搭建",
    mid: "镜头切换中…",
    late: "DI · 编码",
  },
  kling_avatar: {
    queued: "排队中 · 准备声线",
    early: "解析声音 · 对齐唇形",
    mid: "驱动表情 · 合成表演",
    late: "渲染口型 · 编码交付",
  },
  tts: {
    queued: "排队中 · 准备声线",
    early: "解析文本 · 断句取韵",
    mid: "逐字合成中…",
    late: "混音 · 输出",
  },
  wan_videoedit: {
    queued: "排队中 · 装载原片",
    early: "解析原片 · 定位画面元素",
    mid: "重绘画面 · 融合参考",
    late: "渲染成片 · 编码交付",
  },
  ucloud_video: DEFAULT,
  ucloud_image: { queued: "等候开炉", early: "起稿 · 构图", mid: "上色中…", late: "细节修正" },
  mock: { queued: "排队中…", early: "调度…", mid: "生成中…", late: "收尾…" },
  mock_video: { queued: "队列中", early: "热身…", mid: "镜头运转…", late: "导出 mp4" },
};

function pickProviderKey(modelId?: string): string {
  if (!modelId) return "default";
  if (modelId.startsWith("veo-")) return "google_veo";
  if (modelId.startsWith("openai/sora")) return "openai_sora";
  if (modelId.startsWith("Kling-Avatar")) return "kling_avatar";
  if (modelId === "kling-v3" || modelId.startsWith("Kling")) return "kling";
  if (
    modelId.startsWith("speech-") ||
    modelId.startsWith("IndexTeam/") ||
    modelId.startsWith("qwen3-tts")
  ) {
    return "tts";
  }
  if (modelId === "mock/image") return "mock";
  if (modelId === "mock/video") return "mock_video";
  if (modelId === "wan2.7-videoedit") return "wan_videoedit";
  // gemini-omni-flash-edit 是编辑形态模型（原视频+改法→新视频），不是通用 t2i/t2v；
  // 不含 "video" 子串会穿透到 ucloud_image fallback 显示图片工坊文案（review finding 2）
  if (modelId.startsWith("gemini-omni")) return "wan_videoedit";
  if (modelId.startsWith("Wan-AI/") && modelId.endsWith("-T2V")) return "ucloud_video";
  if (modelId.startsWith("MiniMax-Hailuo")) return "ucloud_video";
  if (modelId.includes("video") || modelId.endsWith("-T2V")) return "ucloud_video";
  return "ucloud_image";
}

export function getNarrative(
  state: "queued" | "running" | "succeeded" | "failed",
  progress: number | null,
  modelId?: string,
): string {
  const key = pickProviderKey(modelId);
  const stages = PROVIDERS[key] ?? DEFAULT;
  if (state === "queued") return stages.queued;
  if (state !== "running") return DEFAULT.queued;
  if (progress == null || progress < 0.3) return stages.early;
  if (progress < 0.7) return stages.mid;
  return stages.late;
}
