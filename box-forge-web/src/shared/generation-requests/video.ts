import { referenceVideoFrameRateError, requiresVideoFrameRateCheck, VIDEO_METADATA_CHECKING } from "./videoFrameRate";
import type { ModelInfo, MultiPromptRow } from "../../lib/types";
import { countUnicodeCodePoints } from "../../lib/textLength";
import type { SubmitPayloadOrError } from "../hooks/useGenerationFormBase";
import { referenceVideoDimensionError } from "../../features/text-to-video/lib/referenceVideoConstraints";
import {
  BASE_MODE_HIDDEN_PARAMS,
  LIPSYNC_AUDIO_HIDDEN_PARAMS,
  deriveT2VModelPolicy,
  getRequiredReferenceMediaError,
  isKlingOmniVideo,
  isSeedanceModel,
} from "../../features/text-to-video/lib/modelPolicy";

import { MULTI_SHOT_MAX, MULTI_SHOT_MIN, MULTI_SHOT_PROMPT_MAX } from "../generation-params/lib/multiShot";

export { MULTI_SHOT_MAX, MULTI_SHOT_MIN, MULTI_SHOT_PROMPT_MAX };

const SEEDANCE_PROMPT_DURATION_PATTERNS = [
  /(?<duration>\d{1,2})\s*(?:秒|s|sec|secs|second|seconds)\s*(?:总时长|视频时长|片长|时长)/i,
  /(?:总时长|视频时长|片长|时长)\D{0,8}(?<duration>\d{1,2})\s*(?:秒|s|sec|secs|second|seconds)/i,
  /(?:duration|length)\D{0,8}(?<duration>\d{1,2})\s*(?:s|sec|secs|second|seconds)\b/i,
  /\b(?<duration>\d{1,2})\s*(?:s|sec|secs|second|seconds)\s*(?:duration|video|clip)\b/i,
];

function findExplicitPromptDurationSeconds(prompt: string): number | null {
  for (const pattern of SEEDANCE_PROMPT_DURATION_PATTERNS) {
    const match = prompt.match(pattern);
    const value = match?.groups?.duration;
    if (!value) continue;
    const duration = Number.parseInt(value, 10);
    if (Number.isFinite(duration)) return duration;
  }
  return null;
}

function getSeedancePromptDurationError(
  prompt: string,
  params: Record<string, string | number | boolean>,
  selectedModel: ModelInfo,
): string | null {
  if (!isSeedanceModel(selectedModel)) return null;
  const promptDuration = findExplicitPromptDurationSeconds(prompt);
  if (promptDuration == null) return null;
  const paramDuration = Number(params.duration ?? selectedModel.default_params.duration ?? 5);
  const supportedDurations = (selectedModel.supported_params.duration ?? []).map(Number);
  const promptDurationSupported =
    supportedDurations.length === 0 || supportedDurations.includes(promptDuration);
  if (promptDuration === paramDuration && promptDurationSupported) return null;
  return `提示词里的 ${promptDuration} 秒会被 Seedance 优先当成视频时长，当前参数是 ${paramDuration} 秒；请删掉或改一致后再提交`;
}

/** 上游 modelverse 网关在公网/内网都无法解析的本地 host。dev MinIO 走 localhost,
 *  视频上传后拿到的 presigned URL 是 http://localhost:9000/...,上游 10 次重试都
 *  拉不到 → "max error retries exceeded (10)"。video 不能 base64 inline (doc §3.5
 *  只接 URL 且 mp4 太大),所以 dev 模式 video reference 本质不能用,前端 last-mile
 *  拦截 + 给清晰 error 引导用户。 */
const _LOCAL_VIDEO_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "minio"]);
function isLocalVideoHost(value: string): boolean {
  try {
    return _LOCAL_VIDEO_HOSTS.has(new URL(value).hostname);
  } catch {
    return false;
  }
}

export interface VideoRequestInput {
  prompt: string;
  params: Record<string, string | number | boolean>;
  inputAssetIds: (string | null)[];
  selectedModel: ModelInfo;
  seed: string;
  negativePrompt: string;
  multiShotEnabled: boolean;
  shots: MultiPromptRow[];
  videoAssetId: string | null;
  videoDownloadUrl: string | undefined;
  videoMetadata?: { width?: number | null; height?: number | null; frame_rate?: number | null };
  referenceVideoCheckError?: string | null;
  videoDurationSeconds: number | null;
  audioAssetId: string | null;
  audioDownloadUrl: string | undefined;
  showRefMedia: boolean;
  selectedProjectId?: string | null;
}

/**
 * 视频生成请求组装（自 useT2VForm.buildT2VPayload 原样挪来）：生成页提交时调它；画布执行器在后端
 * 按同一语义组装（app/canvas/request_builder.py::build_video_request），前后端对照用例表 video 段守护两边一致。
 * 纯函数无副作用：校验失败返回中文错误串（生成页 base 把它显示在表单上）。
 */
export function buildVideoRequest({
  prompt,
  params,
  inputAssetIds,
  selectedModel,
  seed,
  negativePrompt,
  multiShotEnabled,
  shots,
  videoAssetId,
  videoDownloadUrl,
  videoMetadata,
  referenceVideoCheckError,
  videoDurationSeconds,
  audioAssetId,
  audioDownloadUrl,
  showRefMedia,
  selectedProjectId,
}: VideoRequestInput): SubmitPayloadOrError {
  const referenceMediaError = getRequiredReferenceMediaError(
    selectedModel,
    inputAssetIds,
    videoAssetId,
  );
  if (referenceMediaError) return referenceMediaError;
  const videoSlot = selectedModel.video_input_slots?.[0];
  if (videoAssetId && requiresVideoFrameRateCheck(videoSlot)) {
    if (referenceVideoCheckError) return referenceVideoCheckError;
    if (!videoMetadata) return VIDEO_METADATA_CHECKING;
    const frameRateError = referenceVideoFrameRateError(videoSlot, videoMetadata.frame_rate);
    if (frameRateError) return frameRateError;
  }
  // 所有分镜时长之和必须等于总时长，多镜头模式与参考视频互斥。
  if (selectedModel.supports_multi_shot === true && multiShotEnabled) {
    if (shots.length < MULTI_SHOT_MIN || shots.length > MULTI_SHOT_MAX) {
      return `分镜数 ${shots.length} 超出范围（应 ${MULTI_SHOT_MIN}-${MULTI_SHOT_MAX}）`;
    }
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i];
      if (!s.prompt.trim()) return `第 ${i + 1} 个分镜内容为空`;
      const shotPromptLength = countUnicodeCodePoints(s.prompt.trim());
      if (shotPromptLength > MULTI_SHOT_PROMPT_MAX) {
        return `第 ${i + 1} 个分镜超过 ${MULTI_SHOT_PROMPT_MAX} 字（当前 ${shotPromptLength} 字）`;
      }
      if (!Number.isFinite(s.duration) || s.duration < 1) {
        return `第 ${i + 1} 个分镜时长须 ≥ 1 秒`;
      }
    }
    // 镜头时长之和必须等于总时长 (doc §3.1 + 2026-05-26 实证)
    const totalDur = Number(params.duration ?? 5);
    const sumDur = shots.reduce((acc, s) => acc + Number(s.duration || 0), 0);
    if (sumDur !== totalDur) {
      return `各镜头时长之和 ${sumDur} 秒，需要等于总时长 ${totalDur} 秒`;
    }
    // multi_shot 与 video 参考互斥 (2026-05-26 实证 D/E 都 Failure)
    if (videoAssetId) {
      return "多镜头自定义与参考视频不能同时用，请关掉其一";
    }
  }
  const {
    isLipSync,
    supportsVideoSlot,
    referType,
    isEditModel,
    isKlingBaseMode,
    editVideoFetchedByProvider,
    supportsRefMediaUrls,
    showsVoiceRefPicker,
  } = deriveT2VModelPolicy({ selectedModel, params, videoAssetId });
  const submitParams: Record<string, string | number | boolean> = { ...params };
  if (selectedModel.supports_negative_prompt === true) {
    const neg = negativePrompt.trim();
    // 缺 metadata 时 fail closed；不再静默退回历史 4000 假设。
    const negMax = selectedModel.negative_prompt_max_length ?? 0;
    const negLength = countUnicodeCodePoints(neg);
    if (negLength > negMax) {
      return `反向提示词超过 ${negMax} 字（当前 ${negLength} 字）`;
    }
    if (neg) submitParams.negative_prompt = neg;
  }
  if (selectedModel.supports_seed === true) {
    const s = seed.trim();
    if (s !== "") submitParams.seed = s;
  }
  const seedancePromptDurationError = getSeedancePromptDurationError(
    prompt,
    submitParams,
    selectedModel,
  );
  if (seedancePromptDurationError) return seedancePromptDurationError;
  if (selectedModel.supports_multi_shot === true && multiShotEnabled) {
    submitParams.multi_shot = true;
    submitParams.shot_type = "customize";
    (submitParams as Record<string, unknown>).multi_prompt = shots.map((s, i) => ({
      index: i + 1,
      prompt: s.prompt.trim(),
      duration: String(s.duration), // 文档要求 string,不是 int
    }));
  }
  // 参考视频:当 model 有 video_input_slots 且用户上传了视频时,塞 params.video_list。
  // spec §6.3 video toggle: refer_type (feature/base) / keep_original_sound (no/yes)
  // 从 params 读 (chip 控制);base 模式 (doc §3.3 输出与原视频等长等比) 跳过 duration
  // / aspect_ratio + 清空 inputAssetIds (doc §3.2 base 不能配首尾帧)。
  if (isLipSync) {
    if (!videoAssetId) return "请先上传需要对口型的原视频";
    if (!videoDownloadUrl) return "原视频的预签名 URL 还在生成,请稍后再点提交";
    if (isLocalVideoHost(videoDownloadUrl)) {
      return "模型无法访问视频输入的本地地址，请联系管理员配置可访问的素材地址";
    }
    submitParams.video_url = videoDownloadUrl;
    submitParams.video_asset_id = videoAssetId;

    const mode = String(params.lip_sync_mode ?? "text");
    if (mode === "audio") {
      if (!audioAssetId) return "音频驱动需要先上传音频";
      if (!audioDownloadUrl) return "音频的预签名 URL 还在生成,请稍后再点提交";
      if (isLocalVideoHost(audioDownloadUrl)) {
        return "模型无法访问音频输入的本地地址，请联系管理员配置可访问的素材地址";
      }
      submitParams.audio_url = audioDownloadUrl;
      submitParams.audio_asset_id = audioAssetId;
      for (const k of LIPSYNC_AUDIO_HIDDEN_PARAMS) delete submitParams[k];
    } else if (
      typeof params.voice_id !== "string" ||
      params.voice_id.trim().length === 0
    ) {
      return "请选择音色";
    }
  } else if (isEditModel) {
    // wan2.7-videoedit：模型静态 required 视频槽（policy.isEditModel），与 Kling
    // base 模式是不同的「编辑」语义——不走 refer_type / sound="off" 校验段。
    // duration 必须用视频真实时长算（不暴露 chip），未知时禁提交而不是瞎发。
    if (!videoAssetId) return "请选择一段要修改的视频";
    if (videoDurationSeconds == null) return "视频时长读取中，稍等片刻再提交";
    if (videoDurationSeconds < 2) {
      return "这段视频不足 2 秒，编辑模型需要 2-10 秒的片段";
    }
    if (videoDurationSeconds > 10) {
      return "这段视频超过 10 秒，编辑模型暂时只吃 10 秒内的片段";
    }
    if (!videoDownloadUrl) return "原视频的预签名 URL 还在生成,请稍后再点提交";
    // Gemini Omni 由 worker 下载并内联视频，其他模型需要上游可访问的地址。
    if (!editVideoFetchedByProvider && isLocalVideoHost(videoDownloadUrl)) {
      return "模型无法访问视频输入的本地地址，请联系管理员配置可访问的素材地址";
    }
    // 时长向下取整，避免提交的时长超过原片。
    submitParams.duration = Math.max(2, Math.min(10, Math.floor(videoDurationSeconds)));
    (submitParams as Record<string, unknown>).video_list = [
      { video_url: videoDownloadUrl },
    ];
    submitParams.video_asset_id = videoAssetId;
  } else if (supportsVideoSlot && videoAssetId) {
    if (!videoDownloadUrl) return "参考视频的预签名 URL 还在生成,请稍后再点提交";
    if (isLocalVideoHost(videoDownloadUrl)) {
      return "模型无法访问参考视频的本地地址，请联系管理员配置可访问的素材地址";
    }
    if (!isKlingOmniVideo(selectedModel)) {
      // wan 系 r2v（wan2.7 / wan3.0）：参考视频只发 video_url；时长与数量上限
      // （wan2.7 图+视频合计 ≤5 / wan3.0 图 ≤10 视频 ≤5，各自 duration 域）由后端
      // builder 权威校验——下方 Kling-O 专属段（dur≤10 / 图≤4 / sound=off /
      // refer_type）对 wan 语义是误伤（2026-08-31 wan3.0-r2v 生产 bug）。
      (submitParams as Record<string, unknown>).video_list = [
        { video_url: videoDownloadUrl },
      ];
      submitParams.video_asset_id = videoAssetId;
    } else {
      if (!isKlingBaseMode) {
        // feature 模式才校验 duration / image 上限;base 模式上游忽略 duration、
        // 且 image_list 仅保留无 type 通用参考 (后端 builder last-mile,前端清空)
        const dur = Number(params.duration ?? 5);
        if (dur > 10) return `参考视频时长上限 10 秒,当前选了 ${dur} 秒,请改小`;
        // inputAssetIds 按各 slot max(1, max_count) 累计展开成扁平数组
        // (useGenerationFormBase slotRanges 同款语义)，尾帧位置必须按累计 offset 算
        // —— slot 序号只在尾帧前全是单图槽时才碰巧等于扁平 index。
        let tailFramePosition = -1;
        let slotOffset = 0;
        for (const slot of selectedModel.image_input_slots ?? []) {
          if (slot.key === "image_tail") {
            tailFramePosition = slotOffset;
            break;
          }
          slotOffset += Math.max(1, slot.max_count);
        }
        if (tailFramePosition >= 0 && Boolean(inputAssetIds[tailFramePosition])) {
          return "参考视频暂不支持尾帧，请移除尾帧后提交";
        }
        const imgCount = inputAssetIds.filter((x): x is string => Boolean(x)).length;
        if (imgCount > 4) return `参考视频时参考图最多 4 张,当前 ${imgCount} 张,请删减`;
      }
      submitParams.sound = "off";
      const videoItem: Record<string, string> = {
        video_url: videoDownloadUrl,
        refer_type: referType,
      };
      const keepSound = params.keep_original_sound;
      if (typeof keepSound === "string" && keepSound) {
        videoItem.keep_original_sound = keepSound;
      }
      (submitParams as Record<string, unknown>).video_list = [videoItem];
      // 同时存 asset_id 入 generation.params (builder 不读这个 key 所以不上游),让
      // 「再次生成」reconcile 能反查 asset 还活着 → 把 videoAssetId 设回 state,submit
      // 时基于新 presigned URL 重新拼 video_list (避免回填过期 URL)
      submitParams.video_asset_id = videoAssetId;
      if (isKlingBaseMode) {
        // base 模式: doc §3.3 duration 无效 + aspect_ratio 可省 → 不发,让后端 builder
        // 严格生成 spec §5 §6 第 5/6 阶段一致的 body
        for (const k of BASE_MODE_HIDDEN_PARAMS) delete submitParams[k];
      }
    }
  }
  // wan2.7-r2v 主角色声音参考:复用 LipSync 遗产音频通道 (audioAssetId/audioDownloadUrl),
  // 仅 showsVoiceRefPicker 且用户传了音频时才发,与 LipSync 分支互斥 (model 不可能同时是
  // 两者) 故共享 submitParams.audio_url/audio_asset_id 键不会冲突。
  if (showsVoiceRefPicker && audioAssetId) {
    if (!audioDownloadUrl) return "声音参考的预签名 URL 还在生成，请稍后再点提交";
    if (isLocalVideoHost(audioDownloadUrl)) {
      return "模型无法访问音频输入的本地地址，请联系管理员配置可访问的素材地址";
    }
    submitParams.audio_url = audioDownloadUrl;
    submitParams.audio_asset_id = audioAssetId;
  }
  // reference media（Seedance 2.0 / H3-R2V）—— asset picker 选取（上传 / 从作品中选），
  // 复用 videoAssetId / audioAssetId 通道；只有面板展开时才发 (收起 = 用户表达「不要」)。
  // 提交时基于新鲜 presigned URL 拼 reference_*_url（worker 侧再改写成公网直链），
  // asset_id 一并入 params 让「再次生成」能反查素材是否还活着。
  if (supportsRefMediaUrls && showRefMedia) {
    if (videoAssetId) {
      if (!videoDownloadUrl) return "参考视频的预签名 URL 还在生成，请稍后再点提交";
      if (isLocalVideoHost(videoDownloadUrl)) {
        return "模型无法访问参考视频的本地地址，请联系管理员配置可访问的素材地址";
      }
      const dimensionError = referenceVideoDimensionError(selectedModel.model_id, videoMetadata);
      if (dimensionError) return dimensionError;
      submitParams.reference_video_url = videoDownloadUrl;
      submitParams.video_asset_id = videoAssetId;
    }
    if (audioAssetId) {
      if (!audioDownloadUrl) return "参考音频的预签名 URL 还在生成，请稍后再点提交";
      if (isLocalVideoHost(audioDownloadUrl)) {
        return "模型无法访问参考音频的本地地址，请联系管理员配置可访问的素材地址";
      }
      submitParams.reference_audio_url = audioDownloadUrl;
      submitParams.audio_asset_id = audioAssetId;
    }
  }
  // multi_shot 启用时主 prompt 被上游忽略；统一换成短标记字符串入库，
  // 避免残留的超长主文本卡住提交，reuse 时也能明确识别。
  const trimmedPrompt = prompt.trim();
  const submitPrompt =
    selectedModel.supports_multi_shot === true && multiShotEnabled
      ? "（多镜头模式生成；prompt 见 params.multi_prompt）"
      : isLipSync && String(params.lip_sync_mode ?? "text") === "audio" && !trimmedPrompt
        ? "（Vidu 对口型音频驱动；文本见音频文件）"
        : trimmedPrompt;
  // base 模式 (refer_type=base) 强制清空 input_asset_ids:doc §3.2 base 不能配
  // 首尾帧,后端 builder 也会丢 typed frames + 通用参考。前端清空给清晰的 UX 信号。
  //
  // 多槽位 model (Kling-O3 有 3 个图槽) 用户跳过中间槽时,不能 filter Boolean 压缩 —
  // 否则 backend 按 pos 解析会错位 (用户填首帧+参考图但跳尾帧 → 压缩成 [首,参],
  // 被错认 [首,尾],参考图被打 type=end_frame)。多槽 model 改用 nil UUID 占位:
  // backend `_build_input_assets` 看到 nil UUID 返 placeholder InputAsset,builder
  // 按 pos 访问到 placeholder 时 _kling_o3_image_url 返 None 自动 skip + pos 累计正确。
  const NIL_UUID = "00000000-0000-0000-0000-000000000000";
  const slotCount = (selectedModel.image_input_slots ?? []).length;
  const isMultiSlotModel = slotCount > 1;
  const finalInputAssetIds = isKlingBaseMode
    ? []
    : isMultiSlotModel
      ? inputAssetIds.map((x) => x ?? NIL_UUID)
      : inputAssetIds.filter((x): x is string => Boolean(x));
  return {
    kind: selectedModel.kind,
    model_id: selectedModel.model_id,
    prompt: submitPrompt,
    params: submitParams,
    input_asset_ids: finalInputAssetIds,
    project_id: selectedProjectId ?? null,
  };
}
