/**
 * Friendly Chinese labels for backend `error_code` values.
 *
 * Backend 把上游异常和本地提交前校验失败都归一化成 `error_code`，video poll
 * 还会写出 `timeout`。前端作品流失败卡（FeedFailedTile）拿到这些英文 code 直接
 * render 不友好（用户看到 `internal` 不知道找谁），且 error_message 原文可能含
 * key_id、daily_limit_amount 等内部信息（quota 超额的真实 message 实测）。
 *
 * 这个字典做两件事：(1) 翻译成中文 title + description；(2) 标 `needsAdmin`
 * 暗示给 UI「这条该提示用户找管理员」。原文 message 默认折叠到 details，不再
 * 直裸显示。
 */

import type { GenerationKind } from "../lib/types";
import type { NotificationKind } from "../shared/notifications/types";

/** 生成类型：作品流用 GenerationKind，通知用 NotificationKind 大类。 */
export type ErrorKindHint = GenerationKind | NotificationKind;

export interface ErrorMeta {
  /** 中文友好标题（替代英文 error_code）。 */
  title: string;
  /** 一两句中文描述，告诉用户接下来该做什么。 */
  description: string;
  /** 是否提示用户联系管理员（quota / unauthorized 类）。 */
  needsAdmin?: boolean;
}

export const ERROR_META: Record<string, ErrorMeta> = {
  quota_exceeded: {
    title: "今日额度已用完",
    description: "今天的生成额度用完了，明天早上 8 点自动恢复。急用请联系管理员加配额。",
    needsAdmin: true,
  },
  rate_limited: {
    title: "请求太频繁",
    description: "短时间内请求太多，稍候片刻再重试。",
  },
  content_filtered: {
    title: "内容被安全策略拦截",
    description: "内容安全检查判定这次的提示词或画面不合规。换个表述、降低敏感细节，或拆分镜头后重试。",
  },
  invalid_request: {
    title: "请求参数有问题",
    description: "这次的参数或素材没通过校验。调整参数或换个素材后重试。",
  },
  unauthorized: {
    title: "访问凭证失效",
    description: "平台的访问凭证失效了，需要管理员重新配置。请联系管理员。",
    needsAdmin: true,
  },
  upstream_unavailable: {
    title: "模型服务暂时不可用",
    description: "模型服务临时抽风了，过会儿重试通常能恢复。",
  },
  internal: {
    title: "生成失败",
    description: "生成时遇到了未知问题。可以重试一次；如反复失败请联系管理员。",
  },
  timeout: {
    title: "等候超时",
    description: "任务提交成功但长时间未拿到结果。重试通常能跑通；如反复超时换一组参数。",
  },
  upstream_short_return: {
    title: "少出了几张",
    description: "这次请求了多张，但模型只出了一部分（它可能不支持一次出多张）。下次把数量改成 1，或换个模型重试。",
  },
  some_assets_persist_failed: {
    title: "部分图保存失败",
    description: "图已经生成出来了，但有几张没能存进作品库。可以重试，或先下载已成功的那几张。",
  },
  all_assets_persist_failed: {
    title: "生成成功但保存失败",
    description: "作品已经生成好了，但没能存进作品库（网络波动或文件过大都可能导致）。重试通常能恢复；如反复失败请联系管理员。",
  },
  worker_interrupted: {
    title: "生成被打断",
    description: "服务在生成途中重启或等待超时，这次任务没有完成。重新生成一次即可；如反复出现请联系管理员。",
  },
  worker_killed_stuck: {
    title: "任务长时间无进展，已被回收",
    description: "这次生成卡住太久，系统自动取消了它。重新生成一次即可；如反复出现请联系管理员。",
  },
  empty_output: {
    title: "模型没有返回内容",
    description: "这次模型没有写出文字，请重试；反复出现时换个模型或调整提示词。",
  },
  canvas_cancelled: {
    title: "这次生成没有开始",
    description: "画布运行已停止，这次生成还没提交给模型，不会计费。需要的话回到画布重新生成。",
  },
};

/**
 * 文本作品的专属提示：通用文案按图片 / 视频写（「画面」「拆分镜头」），对文本不贴切。
 * 只覆盖措辞需要不同的 code，其余沿用 ERROR_META。
 */
const TEXT_ERROR_META: Partial<Record<string, ErrorMeta>> = {
  content_filtered: {
    title: "内容被安全策略拦截",
    description:
      "内容安全检查判定这次的提示词或参考图不合规。改写提示词里的敏感表述、换掉可能不合规的参考图后重试。",
  },
};

/** 作品流用 generation.kind（text_generation），通知用通知类别（text），两种写法都认。 */
function isTextKind(kind: GenerationKind | NotificationKind | null | undefined): boolean {
  return kind === "text_generation" || kind === "text";
}

const FALLBACK: ErrorMeta = {
  title: "未知错误",
  description: "遇到了没见过的问题。可以重试一次；如反复失败请联系管理员。",
};

const KLING_REFERENCE_VIDEO_DIMENSION_RANGE_RE =
  /\bthe video (?:width|height) should not be less than \d+px and larger than \d+px\b/i;
const KLING_REFERENCE_VIDEO_LOCAL_DIMENSION_RE =
  /\bkling-o3 reference video dimensions must be \d+-\d+px per side\b/i;

/**
 * 认得的错误码 / 上游原文 → 中文说明；认不得返回 null（调用方自己决定兜底文案）。
 * `kind` 传作品类型（generation.kind 或通知类别）时，按类型给专属措辞（目前只有文本）。
 * 查表只认自有键：constructor、toString 这类原型上的名字不当成错误码。
 */
export function findErrorMeta(
  code: string | null | undefined,
  message?: string | null,
  kind?: ErrorKindHint | null,
): ErrorMeta | null {
  if (!code) return null;
  // Gemini Omni 语音编辑拒绝历史上落过三种内部码：08-04 前 invalid_request、
  // 08-04 起 upstream_unavailable、08-27 起 content_filtered（上游顶层
  // errors[].code=content_blocked 坐实是策略拦截）。按 message 前置识别，
  // 让新旧任务获得同一份准确提示。
  const speechEditMeta = getSpeechEditUnavailableMeta(message);
  if (speechEditMeta) return speechEditMeta;
  const h3ReferenceAudioMeta = getH3ReferenceAudioMeta(message);
  if (h3ReferenceAudioMeta) return h3ReferenceAudioMeta;
  // 文本节点读视频失败：按原文统一识别素材、预处理工具及模型读视频的问题
  const textVideoMeta = getTextVideoMeta(message);
  if (textVideoMeta) return textVideoMeta;
  // 修复前已落库的 generation 是 internal；新任务会归类为 invalid_request。
  // 在 error_code 分流前按上游原文识别，让新旧任务共享同一份产品提示。
  const klingReferenceVideoDimensionMeta = getKlingReferenceVideoDimensionMeta(message);
  if (klingReferenceVideoDimensionMeta) return klingReferenceVideoDimensionMeta;
  // 模型接入点关闭：新任务是 upstream_unavailable，修复前已落库的是 invalid_request，按原文统一识别
  const closedEndpointMeta = getClosedEndpointMeta(message);
  if (closedEndpointMeta) return closedEndpointMeta;
  // 输入图片被判可能含真人：新任务是 content_filtered，修复前已落库的是 invalid_request，按原文统一识别
  const privacyImageMeta = getPrivacyImageMeta(message);
  if (privacyImageMeta) return privacyImageMeta;
  if (code === "invalid_request") {
    const specific = getInvalidRequestMeta(message);
    if (specific) return specific;
  }
  if (code === "upstream_unavailable") {
    const specific = getUpstreamUnavailableMeta(message, kind);
    if (specific) return specific;
  }
  if (code === "internal") {
    const specific = getInternalMeta(message);
    if (specific) return specific;
  }
  if (isTextKind(kind) && Object.hasOwn(TEXT_ERROR_META, code)) {
    const textMeta = TEXT_ERROR_META[code];
    if (textMeta) return textMeta;
  }
  return Object.hasOwn(ERROR_META, code) ? ERROR_META[code] : null;
}

/**
 * Returns Chinese-friendly title + description for a backend error_code.
 * 认不得的码给「未知错误（码）」兜底，方便用户报给管理员。
 */
export function getErrorMeta(
  code: string | null | undefined,
  message?: string | null,
  kind?: GenerationKind | NotificationKind | null,
): ErrorMeta {
  if (!code) return FALLBACK;
  return findErrorMeta(code, message, kind) ?? { ...FALLBACK, title: `未知错误（${code}）` };
}

function getKlingReferenceVideoDimensionMeta(
  message: string | null | undefined,
): ErrorMeta | null {
  const raw = message ?? "";
  if (
    !KLING_REFERENCE_VIDEO_DIMENSION_RANGE_RE.test(raw) &&
    !KLING_REFERENCE_VIDEO_LOCAL_DIMENSION_RE.test(raw)
  ) {
    return null;
  }
  return {
    title: "参考视频尺寸不符合要求",
    description:
      "当前模型要求参考视频宽高均在 720–2160px 之间。请调整视频分辨率并重新上传后再生成。",
  };
}

/** InvalidEndpoint.ClosedEndpoint 表示接入点关闭或暂不可用。 */
function getClosedEndpointMeta(message: string | null | undefined): ErrorMeta | null {
  if (!(message ?? "").toLowerCase().includes("invalidendpoint.closedendpoint")) return null;
  return {
    title: "模型暂时停止服务",
    description: "这个模型的服务方暂时关闭了接入，不是你的参数或素材问题。请换一个同类模型，或过一会儿再试。",
  };
}

/** 实测的完整错误码（只认它，别的码里带 PrivacyInformation 不算）。 */
const PRIVACY_IMAGE_CODE = "inputimagesensitivecontentdetected.privacyinformation";

/** 输入图片可能含真人，首帧、尾帧和参考图都可能触发审核。 */
function getPrivacyImageMeta(message: string | null | undefined): ErrorMeta | null {
  if (!(message ?? "").toLowerCase().includes(PRIVACY_IMAGE_CODE)) return null;
  return {
    title: "图片可能含真人",
    description:
      "模型判断输入的图片里可能有真实人物（写实风格的人像也可能被这样判定），这次没有生成。请换一张不含真人的图，或改用插画、卡通风格的人物图后再试。",
  };
}

function getSpeechEditUnavailableMeta(
  message: string | null | undefined,
): ErrorMeta | null {
  if (!(message ?? "").toLowerCase().includes("unable to process speech edits")) {
    return null;
  }
  return {
    title: "模型暂不支持语音编辑",
    description:
      "这次请求被模型识别成了语音编辑。如果只想改画面文字，请在提示词中明确“只修改画面文字，保持原声音轨不变”后重试；如果确实要改配音，请换支持语音编辑的工具。",
  };
}

function getH3ReferenceAudioMeta(
  message: string | null | undefined,
): ErrorMeta | null {
  const raw = (message ?? "").trim();
  const lower = raw.toLowerCase();
  const isH3Unreadable =
    lower.includes("minimax h3") && raw.includes("参考音频时长无法识别");
  if (isH3Unreadable) {
    return {
      title: "参考音频时长无法识别",
      description: "请重新导出音频，再上传有效的 2–15 秒音频后重新生成。",
    };
  }

  const isCurrentH3RangeError =
    lower.includes("minimax h3") &&
    raw.includes("参考音频时长须在") &&
    /2\s*-\s*15\s*秒/.test(raw);
  const isHistoricalH3RangeError =
    lower.includes(".audio_url") &&
    lower.includes("audio duration") &&
    /expected\s*\[\s*2000\s*,\s*15000\s*\]\s*ms/.test(lower);
  if (!isCurrentH3RangeError && !isHistoricalH3RangeError) return null;

  const secondsMatch = raw.match(/当前\s*([0-9]+(?:\.[0-9]+)?)\s*秒/i);
  const millisecondsMatch = lower.match(
    /audio duration\s*([0-9]+(?:\.[0-9]+)?)\s*ms/,
  );
  const seconds = secondsMatch
    ? Number(secondsMatch[1])
    : millisecondsMatch
      ? Number(millisecondsMatch[1]) / 1000
      : null;
  const currentDuration =
    seconds != null && Number.isFinite(seconds) ? `当前约 ${seconds.toFixed(1)} 秒；` : "";
  return {
    title: "参考音频时长不符合要求",
    description: `${currentDuration}请裁剪或更换为 2–15 秒音频后重新生成。`,
  };
}

/**
 * 文本节点接了视频、生成失败时后端给的原因（app/providers/ucloud_chat.py），按原文里的
 * 关键一句识别。画布卡片只显示标题，所以标题直接点出是视频的问题。
 */
const TEXT_VIDEO_ERROR_META: ReadonlyArray<readonly [mark: string, meta: ErrorMeta]> = [
  ["这段视频读不出来", { title: "这段视频读不出来", description: "请换一个 MP4 / MOV 文件后重试。" }],
  ["这段视频太大了", { title: "这段视频太大了", description: "请压缩或换一段短一点的再试。" }],
  ["这段视频的实际时长不符合要求", {
    title: "视频时长不符合要求",
    description: "请换一段实际时长在 1–120 秒内的视频后重试。",
  }],
  ["video preparation failed:", {
    title: "视频预处理暂时失败",
    description: "请重试一次；如反复失败，请联系管理员。",
  }],
  ["模型这次没有读到视频内容", { title: "模型这次没有读到视频", description: "请重试一次。" }],
];

function getTextVideoMeta(message: string | null | undefined): ErrorMeta | null {
  const raw = message ?? "";
  return TEXT_VIDEO_ERROR_META.find(([mark]) => raw.includes(mark))?.[1] ?? null;
}

function getInvalidRequestMeta(message: string | null | undefined): ErrorMeta | null {
  const lower = (message ?? "").toLowerCase();
  if (
    (lower.includes("doubao-seedance-2-0") &&
      /video pixel count.*greater than or equal to 407696\b/.test(lower)) ||
    (lower.includes("seedance 2.0") && lower.includes("参考视频总像素") && lower.includes("407696"))
  ) {
    return {
      title: "参考视频分辨率过低",
      description: "Seedance 2.0 要求参考视频总像素（宽×高）至少为 407696，例如 480×854。请换用更高分辨率的参考视频；修改输出分辨率不能解决这个问题。",
    };
  }
  if (lower.includes("jfif")) {
    return {
      title: "这张参考图暂不兼容",
      description:
        "JFIF 图片内容通常是有效的 JPEG。请重新上传这张图片，系统会自动按 JPG 兼容处理后再生成。",
    };
  }
  if (
    lower.includes("seed") &&
    (lower.includes("cannot unmarshal number") ||
      lower.includes("seed out of range") ||
      lower.includes("seed must be an integer between"))
  ) {
    return {
      title: "随机种子超出范围",
      description: "清空随机种子让系统自动生成，或输入页面提示范围内的整数后重试。",
    };
  }
  if (
    lower.includes("gpt-image-2") &&
    lower.includes("1024x1024") &&
    lower.includes("quality=high")
  ) {
    return {
      title: "这个参数组合不可用",
      description: "GPT Image 2 的 1024×1024 + 高画质组合容易卡死。请换 1536×1024 等其他分辨率，或把画质降一档。",
    };
  }
  if (
    lower.includes("requires 'images'") ||
    lower.includes("multipart edit requires at least 1 input image")
  ) {
    return {
      title: "缺少参考图",
      description: "这个模型需要至少 1 张参考图。请先上传或选择参考图后再提交。",
    };
  }
  if (lower.includes("no image returned") && lower.includes("no_image")) {
    return {
      title: "模型没有返回图片",
      description: "Gemini 这次没有生成可用图片。通常是参考图、编辑目标或提示词触发了模型限制；请简化提示词、换更清晰的参考图，或换其他图片模型重试。",
    };
  }
  if (
    lower.includes("input asset(s) not found or not owned") ||
    lower.includes("input asset(s) not found or deleted")
  ) {
    return {
      title: "参考素材不可用",
      description: "重新选择参考图或视频后重试。旧任务里引用的素材可能已删除、不可用，或来自修复前的错误校验。",
    };
  }
  if (lower.includes("reference video must be 3-10 seconds")) {
    return {
      title: "参考视频时长不符合要求",
      description: "请选择 3 到 10 秒的参考视频后重试。",
    };
  }
  if (lower.includes("reference video must be 24-60 fps")) {
    return {
      title: "参考视频帧率不符合要求",
      description: "请把参考视频导出为 24 到 60 fps 后重新上传并重试。",
    };
  }
  if (lower.includes("inpaint image must match the requested width and height")) {
    return {
      title: "参考图尺寸不匹配",
      description: "Sora 2 要求参考图分辨率与所选输出尺寸完全一致。请先裁剪或缩放到目标尺寸后重新生成。",
    };
  }
  if (
    lower.includes("image file size") &&
    lower.includes("exceeds the maximum allowed size")
  ) {
    return {
      title: "参考图文件太大",
      description: "这张参考图超过了当前模型的大小上限。请按页面提示压缩到当前模型允许的大小以内，或导出更小尺寸后重新上传。",
    };
  }
  if (lower.includes("image file is empty")) {
    return {
      title: "参考图文件为空",
      description: "这张参考图没有可读取的图片内容。请重新导出图片后上传。",
    };
  }
  if (lower.includes("image mime type") && lower.includes("is not supported")) {
    return {
      title: "参考图格式不支持",
      description: "当前模型不支持这张参考图的格式。请导出为页面提示的 JPG、PNG、WebP 或对应格式后重新上传。",
    };
  }
  if (lower.includes("image dimensions could not be read")) {
    return {
      title: "参考图无法读取",
      description: "系统无法读取这张参考图的尺寸。请重新导出为有效图片后上传。",
    };
  }
  if (lower.includes("image dimensions") && lower.includes("too small")) {
    return {
      title: "参考图尺寸太小",
      description: "当前模型要求参考图达到最低宽高。请换一张更清晰的大图，或放大导出后重新上传。",
    };
  }
  if (lower.includes("image dimensions") && lower.includes("too large")) {
    return {
      title: "参考图尺寸太大",
      description: "当前模型限制参考图最大宽高。请缩小导出后重新上传。",
    };
  }
  if (lower.includes("image aspect ratio") && lower.includes("outside the allowed range")) {
    return {
      title: "参考图比例不符合要求",
      description: "当前模型限制参考图的宽高比。请先裁剪到页面提示的比例范围后重新上传。",
    };
  }
  // 后端两层（提交时校验 / worker 侧兜底）现在共用同一句中文；英文分支保留，
  // 用于识别本次改动之前已经落库的历史 generation.error_message。
  if (
    lower.includes("first and tail image dimensions are too different") ||
    (message ?? "").includes("首尾帧尺寸不接近")
  ) {
    return {
      title: "首尾帧尺寸差距过大",
      description: "Vidu 首尾帧要求两张图的宽高接近。请把首帧和尾帧裁剪或缩放到相近尺寸后重试。",
    };
  }
  return null;
}

function getInternalMeta(message: string | null | undefined): ErrorMeta | null {
  const lower = (message ?? "").toLowerCase();
  // MiniMax-H3 等上游异步失败时只给逐字的 "task failed"（2026-08-11 实证：
  // 同请求一挂一成的非确定性故障，重试大概率成功）。仅精确匹配——一旦上游
  // 开始返回带具体原因的文案，就让它走通用兜底把信息露出来。
  if (lower.trim() === "task failed") {
    return {
      title: "模型这次没出成片",
      description:
        "模型服务处理时出了问题，不是你的素材或参数导致的。直接重试通常能成功；如果连续失败，请稍等几分钟或换个同类模型。",
    };
  }
  if (
    lower.includes("requires 'images'") ||
    lower.includes("multipart edit requires at least 1 input image")
  ) {
    return {
      title: "缺少参考图",
      description: "这个模型需要至少 1 张参考图。请先上传或选择参考图后再提交。",
    };
  }
  if (lower.includes("internalserviceerror")) {
    return {
      title: "模型服务内部错误",
      description: "上游模型服务处理失败，不是你的素材格式问题。可以重试一次；如反复失败，请先换同类模型或稍后再试。",
    };
  }
  return null;
}

const SLOW_RESULT_REASON = "这次模型迟迟没有返回结果，超过了平台的等待上限。";

function slowResultAdvice(kind: ErrorKindHint | null | undefined): string | null {
  if (kind === "text_to_image" || kind === "image") {
    return "试试降低画质或尺寸、减少张数后再生成，或换个模型。";
  }
  if (kind === "text_to_speech" || kind === "audio") {
    return "试试缩短文字后再生成，或换个模型。";
  }
  return null;
}

function getUpstreamUnavailableMeta(
  message: string | null | undefined,
  kind?: ErrorKindHint | null,
): ErrorMeta | null {
  const lower = (message ?? "").toLowerCase();
  if (lower.includes("polling timeout")) {
    return {
      title: "模型处理时间过长",
      description: "任务已提交给模型，但等待时间超过平台上限。可以稍后重试；如果同一模型反复超时，建议先降低时长、分辨率或关闭音频。",
    };
  }
  // 单次请求超时只对同步出结果的图片 / 语音说明「这一单太慢」；视频、数字人此时只是
  // 提交任务，超时多半是服务整体卡住，沿用通用提示。时间预算用完对所有类型都成立。
  const advice = slowResultAdvice(kind);
  if (lower.includes("time budget") || (advice && lower.includes("readtimeout"))) {
    return {
      title: "模型处理时间过长",
      description: (advice ?? "稍后重试通常能恢复；如果反复出现，换个模型试试。") + SLOW_RESULT_REASON,
    };
  }
  return null;
}
