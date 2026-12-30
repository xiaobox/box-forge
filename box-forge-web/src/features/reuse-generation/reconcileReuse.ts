import type {
  GenerationKind,
  GenerationReuseSnapshot,
  ModelParamValue,
  ModelInfo,
  ReuseAdjustment,
} from "../../lib/types";
import { imageFreeParam } from "../../shared/generation-params/lib/imagePolicy";
import { isRefMediaUrlCompat, isViduImageToVideo } from "../text-to-video/lib/modelPolicy";

export interface ReconcileResult {
  prompt: string;
  modelId: string;
  params: Record<string, string | number | boolean>;
  inputAssetIds: (string | null)[];
  /** Kling-O3 / 编辑模型（video_input_slots）与 Seedance 2.0 / H3-R2V 参考媒体
   *  （isRefMediaUrlCompat）共用：从 source.params.video_asset_id 反查存活情况；
   *  null = 历史 generation 没传 / asset 已软删，UI 留空槽。 */
  videoAssetId: string | null;
  /** wan2.7-r2v 主角色声音参考 / Vidu LipSync 音频驱动 / Seedance 2.0 与 H3-R2V
   *  参考音频共用同一个 audio_asset_id 字段（通用回填，不按 model 类型门控——各
   *  消费路径在 policy 层判断是否使用）；null = 历史 generation 没传 / asset 已软删。 */
  audioAssetId: string | null;
  adjustments: ReuseAdjustment[];
}

interface ReconcileOptions {
  /** 当前页面的目标 kind。t2i 页接 t2v 历史时 mismatch。可选；不传不检查。 */
  pageKind?: GenerationKind;
}

const EMPTY_RESULT: ReconcileResult = {
  prompt: "",
  modelId: "",
  params: {},
  inputAssetIds: [],
  videoAssetId: null,
  audioAssetId: null,
  adjustments: [],
};

/**
 * Reconcile a historical generation snapshot to fit the current model registry.
 *
 * `liveAssetIds`: caller MUST pass a Set (use `new Set()` for "all dead" /
 * "unknown — pessimistic"). Reconcile treats absence as dead.
 */
export function reconcileReuse(
  source: GenerationReuseSnapshot,
  available: ModelInfo[],
  liveAssetIds: Set<string>,
  options: ReconcileOptions = {},
): ReconcileResult {
  const adjustments: ReuseAdjustment[] = [];

  // kind mismatch：跳过回填（t2v 页同时接 text_to_video / image_to_video）
  if (options.pageKind) {
    const ok =
      source.kind === options.pageKind ||
      (options.pageKind === "text_to_video" && source.kind === "image_to_video");
    if (!ok) {
      return {
        ...EMPTY_RESULT,
        adjustments: [
          { kind: "kind_mismatch", original: source.kind, pageKind: options.pageKind },
        ],
      };
    }
  }

  if (available.length === 0) {
    return { ...EMPTY_RESULT, prompt: source.prompt };
  }

  let model = available.find((m) => m.model_id === source.model_id);
  if (!model) {
    model = available[0];
    adjustments.push({
      kind: "model",
      original: source.model_id,
      fallback: model.model_id,
    });
  }

  const params: Record<string, string | number | boolean> = {};
  // seed 显式保留:它是任意 int 不在 supported_params 枚举里,会被下面的 generic loop
  // continue 丢掉(2026-05-20 reuse 不回填 bug)。useT2VForm/useT2IForm 的 pending 消费
  // 会从 params.seed 抽进独立 seed state,所以保留在 params 里就够。
  if (model.supports_seed === true) {
    const sv = source.params.seed;
    if (typeof sv === "number") {
      params.seed = sv;
    } else if (typeof sv === "string" && sv.length > 0) {
      // seed 可能是完整 int64；保持十进制字符串，禁止经过 JavaScript Number。
      params.seed = sv;
    }
  }
  // voice_id 显式保留：Vidu q3-pro 通过独立 VoiceSelect 组件渲染 (data: viduVoices.ts
  // 302 条)，没有写进 supported_params (302 chip 不现实)，所以会被下面的 generic loop
  // continue 丢掉。和 seed 同样的范式：只在 target model 也是 Vidu i2v 时保留 (跨厂商
  // 复用没意义)。
  if (isViduImageToVideo(model) && typeof source.params.voice_id === "string") {
    params.voice_id = source.params.voice_id;
  }
  for (const [k, v] of Object.entries(source.params)) {
    if (k === "seed") continue; // 已在上面 supports_seed 分支显式处理
    if (k === "voice_id") continue; // 已在上面 Vidu 分支显式处理
    if (imageFreeParam(model, k, v) || (k === "prompt_extend_mode" && model.supported_params[k] && v === "agent")) { params[k] = v as ModelParamValue; continue; }
    const opts = model.supported_params[k];
    if (!opts) continue; // 该模型不支持 → 静默丢
    if (opts.includes(v as ModelParamValue)) {
      params[k] = v as string | number | boolean;
      continue;
    }
    const candidate = (model.default_params[k] ?? opts[0]) as string | number | boolean;
    const fallback = opts.includes(candidate as never) ? candidate : opts[0];
    params[k] = fallback;
    adjustments.push({
      kind: "param",
      key: k,
      original: v as string | number | boolean,
      fallback,
    });
  }
  // 补 supported_params 里 source 没设过的 key
  for (const [k, opts] of Object.entries(model.supported_params)) {
    if (k in params) continue;
    const candidate = (model.default_params[k] ?? opts[0]) as string | number | boolean;
    params[k] = opts.includes(candidate as never) ? candidate : opts[0];
  }

  // input assets：保留顺序，失效填 null（slotIndex 防错位）
  // nil UUID 是空槽 sentinel(多槽位 model 跳过中间槽时,frontend 用 nil UUID 占位
  // 防 backend pos 解析错位,见 shared/generation-requests/video.ts::buildVideoRequest + persist.py
  // _build_input_assets);reconcile 复用时该槽位本就该是空,silently 返 null,
  // 不报 "已删除" adjustment 否则 UI 误导用户去重传不存在的图。
  const NIL_UUID = "00000000-0000-0000-0000-000000000000";
  const inputAssetIds: (string | null)[] = source.input_asset_ids.map((id, i) => {
    if (id === NIL_UUID) return null;
    if (liveAssetIds.has(id)) return id;
    adjustments.push({ kind: "asset", original: id, slotIndex: i });
    return null;
  });

  // 参考视频 asset 反查：source.params.video_asset_id 不进 input_asset_ids（spec
  // 2026-05-20-kling-omni-video-reference §5.3 决策），但 generation.params 里全量
  // 入库，reconcile 时若 (a) 当前 model 仍有 video_input_slot 且 (b) asset 还活着
  // → 设回 state；不然 UI 留空槽并加一条 adjustment 提示用户。
  let videoAssetId: string | null = null;
  const rawVideoAssetId = source.params.video_asset_id;
  if (typeof rawVideoAssetId === "string" && rawVideoAssetId.length > 0) {
    // ref-media 模型（Seedance 2.0 / H3-R2V）无 video_input_slots 但同样消费
    // video_asset_id（参考视频 asset picker，2026-08-06 起）——一并放行。
    const modelSupportsVideo =
      (model.video_input_slots?.length ?? 0) > 0 || isRefMediaUrlCompat(model);
    if (modelSupportsVideo && liveAssetIds.has(rawVideoAssetId)) {
      videoAssetId = rawVideoAssetId;
    } else {
      // model 不支持视频参考 或 asset 已软删
      adjustments.push({ kind: "asset", original: rawVideoAssetId, slotIndex: -1 });
    }
  }
  // submit 时会重新拼 params.video_list，从 reconcile 返回的 params 里也删一份过期值
  delete params.video_list;
  delete params.video_asset_id;

  // 主角色声音 / LipSync 音频驱动共用同一个 audio_asset_id 字段：source.params.audio_asset_id
  // 存在且 asset 还活着 → 设回 state；不按 model 类型门控（"通用回填"——两种消费路径各自在
  // policy 层判断是否使用，reconcile 只管 asset 是否还活着）。无论存活与否都从 params 字典删掉
  // audio_url / audio_asset_id，防止把过期的预签名 URL 双写进去（submit 时会基于新鲜
  // presigned URL 重新拼）。
  let audioAssetId: string | null = null;
  const rawAudioAssetId = source.params.audio_asset_id;
  if (typeof rawAudioAssetId === "string" && rawAudioAssetId.length > 0) {
    if (liveAssetIds.has(rawAudioAssetId)) {
      audioAssetId = rawAudioAssetId;
    } else {
      adjustments.push({ kind: "asset", original: rawAudioAssetId, slotIndex: -1 });
    }
  }
  delete params.audio_url;
  delete params.audio_asset_id;

  // reference_video_url / reference_audio_url（Seedance 2.0 / H3-R2V）：
  // 2026-08-06 起表单是 asset picker，提交时基于 video_asset_id / audio_asset_id
  // 重新解析新鲜 URL——过期 URL 一律从 params 删掉。旧版 URL 粘贴形式的历史
  // generation（有 URL、无对应 asset_id）无法映射回作品库素材，不回填，出一条
  // adjustment 让用户重新选。
  const rawVideoUrl = source.params.reference_video_url;
  if (
    typeof rawVideoUrl === "string" &&
    rawVideoUrl.length > 0 &&
    !(typeof rawVideoAssetId === "string" && rawVideoAssetId.length > 0)
  ) {
    adjustments.push({ kind: "ref_media_dropped", media: "video" });
  }
  const rawAudioUrl = source.params.reference_audio_url;
  if (
    typeof rawAudioUrl === "string" &&
    rawAudioUrl.length > 0 &&
    !(typeof rawAudioAssetId === "string" && rawAudioAssetId.length > 0)
  ) {
    adjustments.push({ kind: "ref_media_dropped", media: "audio" });
  }
  delete params.reference_video_url;
  delete params.reference_audio_url;

  return {
    prompt: source.prompt,
    modelId: model.model_id,
    params,
    inputAssetIds,
    videoAssetId,
    audioAssetId,
    adjustments,
  };
}
