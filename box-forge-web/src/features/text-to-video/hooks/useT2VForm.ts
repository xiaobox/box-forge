import { useReferenceVideoMetadata } from "../../../shared/hooks/useReferenceVideoMetadata";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Generation, ModelInfo } from "../api";
import { getAssetDownloadUrl } from "../../image-to-video/api";
import type { MultiPromptRow } from "../../../lib/types";
import { useGenerationFormBase } from "../../../shared/hooks/useGenerationFormBase";
import { buildVideoRequest } from "../../../shared/generation-requests";
import { useVideoEditEntry } from "../../../shared/hooks/useVideoEditEntry";
import type { ReconcileResult } from "../../reuse-generation/reconcileReuse";
import {
  deriveT2VModelPolicy,
  getRequiredReferenceMediaError,
  isRefMediaUrlCompat,
  isViduLipSync,
} from "../lib/modelPolicy";
import { t2vAssetPairGuard, t2vAssetSubmitGuard } from "../lib/assetGuards";
import { makeShotRow } from "../../../shared/generation-params/lib/multiShot";
import { normalizeParams } from "../../../shared/generation-params/lib/normalizeParams";
import type { VideoParamsValue } from "../../../shared/generation-params/types";

const T2V_MODEL_FILTER = (m: ModelInfo) =>
  m.kind === "text_to_video" || m.kind === "image_to_video";

interface Params {
  onCreated: (g: Generation) => void;
  initialPrompt: string;
  isGenerating: boolean;
  /** 复用历史 generation 时传入；hook 内部 fetch + reconcile + 一次性应用到表单 state。 */
  reuseFromGenerationId?: string;
  /** 每次用户显式触发「再次生成」时递增；同 id 重复点击也要重新回填。 */
  reuseRequestKey?: number;
  /** 作品归属项目；省略/无效时后端兜底落默认项目。 */
  selectedProjectId?: string | null;
  /** `?editAsset=<asset_id>` command 捕获到的作品 id（详情弹层「编辑这段视频」）。 */
  editAssetId?: string;
  /** `?editModel=<model_id>` hint：源作品的模型。编辑型且在我的列表时优先选它
   *  （gemini-omni 出片继续用 gemini-omni 编），否则回落默认编辑模型。 */
  editModelId?: string;
  /** 每次用户显式点击「编辑这段视频」时递增；同 id 重复点击也要重新应用。 */
  editAssetRequestKey?: number;
}

/**
 * t2v + i2v 混排页的表单 hook。100% 走 useGenerationFormBase；t2v 独有：
 * - 8 个 extra state: refVideoUrl/refAudioUrl/showRefMedia/negativePrompt/
 *   videoAssetId/showMultiShot/multiShotEnabled/shots
 * - videoUrlQuery: 参考视频 presigned URL (跟 InputVideoPicker 共享 TanStack cache)
 * - Seedance 1.5 互斥同步 effect: draft=true 时 service_tier 强制 default
 * - reuse pending ref: 换模型路径必须把 video/refMedia 字段存这里,等
 *   onSelectedModelReset 跑完后再回填 (base reset 内 caller 看不见 sameModel)
 * - 请求组装：shared/generation-requests/video.ts::buildVideoRequest
 *
 * 详见 spec: 接口约定
 */
export function useT2VForm(p: Params) {
  // ─── t2v-only state ────────────────────────────────────────────────
  // ref media（Seedance 2.0 / H3-R2V）复用下方 videoAssetId / audioAssetId 通道
  //（与 Kling video_list / LipSync / wan 声音参考按模型互斥，共享安全）；
  // showRefMedia 只控制面板开合 + 提交门（收起 = 用户表达「不要」）。
  const [showRefMedia, setShowRefMedia] = useState(false);
  const [negativePrompt, setNegativePrompt] = useState("");
  const [videoAssetId, setVideoAssetIdRaw] = useState<string | null>(null);
  // wan2.7-videoedit 编辑分支专用：<video> onLoadedMetadata 上报的真实时长（秒）。
  // 编辑时长不能超过原视频。元数据就绪前禁止提交。
  const [videoDurationSeconds, setVideoDurationSeconds] = useState<number | null>(null);
  // 清空视频（picker 移除 / 模型切换 reset）时同步清掉已采的时长，防止残留旧值
  // 骗过 2-10s 校验或算出错误 duration。新选一段视频时不主动清（换片会重新
  // loadedmetadata 自然覆盖，见 InputVideoPicker）。
  const setVideoAssetId = (id: string | null) => {
    setVideoAssetIdRaw(id);
    if (id === null) setVideoDurationSeconds(null);
  };
  const [audioAssetId, setAudioAssetId] = useState<string | null>(null);
  const [showMultiShot, setShowMultiShot] = useState(false);
  const [multiShotEnabled, setMultiShotEnabled] = useState(false);
  const [shots, setShots] = useState<MultiPromptRow[]>(() => [makeShotRow()]);

  // 参考视频:download URL 用 useQuery 异步取,跟 InputVideoPicker 用同样 queryKey
  // 共享 TanStack cache;submit 时若 ready 则直接用,未 ready 则提示「再等一下」。
  const videoUrlQuery = useQuery({
    queryKey: ["video-asset-preview", videoAssetId],
    enabled: !!videoAssetId,
    queryFn: async () => {
      if (!videoAssetId) return null;
      return await getAssetDownloadUrl(videoAssetId);
    },
    staleTime: 5 * 60 * 1000,
  });

  const audioUrlQuery = useQuery({
    queryKey: ["audio-asset-preview", audioAssetId],
    enabled: !!audioAssetId,
    queryFn: async () => {
      if (!audioAssetId) return null;
      return await getAssetDownloadUrl(audioAssetId);
    },
    staleTime: 5 * 60 * 1000,
  });

  // reuse 换模型路径:onApplyReuse(sameModel=false) 时把 t2v-only 字段存这里,
  // 后续 setModelId 触发 reset effect 时 onSelectedModelReset 消费 ref 回填。
  // sameModel=true 不走 ref (reset effect 不跑,直接在 callback 内立即 set)。
  const t2vReusePendingRef = useRef<ReconcileResult | null>(null);

  // editAsset command 的入口模型：优先 `?editModel=` hint（源作品模型，编辑型且
  // 在我的列表时命中——继续编辑链跨会话不换模型），否则第一个 required 视频槽
  // entry（如 wan2.7-videoedit）。F7 整类关闭 / 无此类 entry 时为 null —— no-op。
  const editEntry = useVideoEditEntry(p.editModelId);
  // editAsset 换模型路径:setModelId 触发的 reset effect 会把 videoAssetId 清空,
  // 这里存 pending 让 onSelectedModelReset 消费后再回填(同 t2vReusePendingRef 手法)。
  const editAssetPendingRef = useRef<{ assetId: string; modelId: string } | null>(null);
  // 记录上次已应用的 editAsset command key,防止同一次 command 被重复 apply
  // (id-based gate,mirror reuse 的 lastAppliedReuseRef 范式)。
  const lastAppliedEditKeyRef = useRef<number | undefined>(undefined);

  // ─── base hook (含 7 个 callback) ──────────────────────────────────
  const base = useGenerationFormBase({
    ...p,
    modelFilter: T2V_MODEL_FILTER,
    // t2v 专属参考图校验（Sora2 尺寸 / Vidu 首尾帧配对）以 guard 注入，base 不认识模型名。
    assetSubmitGuard: t2vAssetSubmitGuard,
    assetPairGuard: t2vAssetPairGuard,
    reuseExtraProbeIds: (snap) => {
      // 多 probe params.video_asset_id (仅 Kling-O3 类) + params.audio_asset_id
      // (LipSync 音频驱动 / wan2.7-r2v 主角色声音共用同一字段名,通用 probe),
      // reconcile 据此决定带回 / 弃置
      const ids: string[] = [];
      const vid = snap.params?.video_asset_id;
      if (typeof vid === "string" && vid.length > 0) ids.push(vid);
      const aid = snap.params?.audio_asset_id;
      if (typeof aid === "string" && aid.length > 0) ids.push(aid);
      return ids;
    },
    onSelectedModelReset: (model) => {
      const pending = t2vReusePendingRef.current;
      if (pending && pending.modelId === model.model_id) {
        // 置换视频时清掉旧时长。同一视频不会重新触发 onLoadedMetadata，保留已采集值。
        if (pending.videoAssetId !== videoAssetId) {
          setVideoDurationSeconds(null);
        }
        setVideoAssetId(pending.videoAssetId);
        setAudioAssetId(pending.audioAssetId ?? null);
        const isCompat = isRefMediaUrlCompat(model);
        setShowRefMedia(
          isCompat && (pending.videoAssetId !== null || pending.audioAssetId !== null),
        );
        // negativePrompt / multiShot 在 reuse 流程暂不接管 (YAGNI),仍走默认清空
        setNegativePrompt("");
        setShowMultiShot(false);
        setMultiShotEnabled(false);
        setShots([makeShotRow()]);
        t2vReusePendingRef.current = null;
        return;
      }
      // 默认 reset:全部清空 + shots 默认时长按 default_params / supported_params 推断
      setShowRefMedia(false);
      setNegativePrompt("");
      setVideoAssetId(null);
      setAudioAssetId(null);
      setShowMultiShot(false);
      setMultiShotEnabled(false);
      const defaultDur =
        (model.default_params?.duration as number | undefined) ??
        (model.supported_params.duration?.[0] as number | undefined) ??
        5;
      setShots([makeShotRow({ duration: defaultDur })]);
      t2vReusePendingRef.current = null; // 防御:清 stale pending

      // editAsset command 换模型路径:消费 pending,把要编辑的视频回填进刚重置好
      // 的 videoAssetId(此前一行已被清成 null,这里覆盖成目标 asset)。
      const editPending = editAssetPendingRef.current;
      if (editPending && editPending.modelId === model.model_id) {
        setVideoAssetId(editPending.assetId);
        editAssetPendingRef.current = null;
      }
    },
    onApplyReuse: (_snap, _live, sameModel, result) => {
      if (sameModel) {
        // 同模型 re-navigation:selectedModel 没变,reset effect 不跑,直接 set
        // 同上:换的通常是新视频,必须先清旧 duration 强制重新采集,不能让 wrapper 的
        // "非空不清"分支放行旧值残留。同一性 guard 同上(id 不变时 <video> 不重触发
        // onLoadedMetadata,无条件清空会把用户卡死在「视频时长读取中」——复审实证)。
        if (result.videoAssetId !== videoAssetId) {
          setVideoDurationSeconds(null);
        }
        setVideoAssetId(result.videoAssetId);
        setAudioAssetId(result.audioAssetId ?? null);
        const isCompat = isRefMediaUrlCompat(base.selectedModel);
        setShowRefMedia(
          isCompat && (result.videoAssetId !== null || result.audioAssetId !== null),
        );
      } else {
        // 换模型:存 pending,等 setModelId 触发 reset effect → onSelectedModelReset 消费
        t2vReusePendingRef.current = result;
      }
    },
    submitAllowsEmptyPrompt: () =>
      (base.selectedModel?.supports_multi_shot === true && multiShotEnabled) ||
      (isViduLipSync(base.selectedModel) && base.params.lip_sync_mode === "audio"),
    submitIgnoresPrompt: () =>
      base.selectedModel?.supports_multi_shot === true && multiShotEnabled,
    buildSubmitPayload: ({ prompt, params, inputAssetIds, selectedModel, seed }) =>
      buildVideoRequest({
        prompt,
        params,
        inputAssetIds,
        selectedModel,
        seed,
        negativePrompt,
        multiShotEnabled,
        shots,
        videoAssetId,
        videoDownloadUrl: videoUrlQuery.data?.download_url,
        videoMetadata: referenceVideoCheck.metadata ?? videoUrlQuery.data ?? undefined,
        referenceVideoCheckError: referenceVideoCheck.error,
        videoDurationSeconds,
        audioAssetId,
        audioDownloadUrl: audioUrlQuery.data?.download_url,
        showRefMedia,
        selectedProjectId: p.selectedProjectId,
      }),
  });

  const referenceVideoCheck = useReferenceVideoMetadata(
    videoAssetId,
    base.selectedModel?.video_input_slots?.[0],
  );

  // A shortcut can also copy a preflight message into the form's error area.
  // Remove that specific message when the selected asset/model/check changes.
  const previousVideoCheckErrorRef = useRef<string | null>(null);
  const { error: formError, setError: setFormError } = base;
  useEffect(() => {
    const previous = previousVideoCheckErrorRef.current;
    previousVideoCheckErrorRef.current = referenceVideoCheck.error;
    if (previous && previous !== referenceVideoCheck.error && formError === previous) {
      setFormError(null);
    }
  }, [referenceVideoCheck.error, formError, setFormError]);

  // editAsset command 应用:id-based gate(mirror reuse 的 lastAppliedReuseRef 范式)
  // 防止同一次 command 被重复 apply。无编辑模型时(F7 整类关闭 / 无 entry)不动表单,
  // 等 editEntry 变为非 null(如 models 查询刚加载完)时这个 effect 会自然重跑一次
  // (依赖数组含 editEntry,key 还没被记为已应用)。
  //
  // prompt 清空对同模型 / 换模型两条路径都直接调 base.setPrompt(""),不需要走
  // pending ref —— base 的 model-reset effect 从不touch prompt,这里独立设置不会
  // 被覆盖。videoAssetId 则不同:换模型会触发 reset effect 把它清成 null,所以
  // 换模型分支必须走 editAssetPendingRef,由 onSelectedModelReset 消费后回填。
  useEffect(() => {
    if (!p.editAssetId) return;
    if (p.editAssetRequestKey === lastAppliedEditKeyRef.current) return;
    if (!editEntry) return;
    lastAppliedEditKeyRef.current = p.editAssetRequestKey;
    base.setPrompt("");
    if (base.selectedModel?.model_id === editEntry.model_id) {
      // 已经在编辑模型上:reset effect 不会跑,直接 set。
      // 编辑另一段视频时先清空原片时长，避免新视频元数据就绪前提交旧值。
      if (p.editAssetId !== videoAssetId) {
        setVideoDurationSeconds(null);
      }
      setVideoAssetId(p.editAssetId);
    } else {
      // 换模型:存 pending,等 setModelId 触发的 reset effect 消费。
      editAssetPendingRef.current = { assetId: p.editAssetId, modelId: editEntry.model_id };
      base.setModelId(editEntry.model_id);
    }
  }, [
    p.editAssetId,
    p.editAssetRequestKey,
    editEntry,
    base.selectedModel,
    base.setModelId,
    videoAssetId,
    base.setPrompt,
  ]);

  // 模型相关的参数联动（Seedance 1.5 样片只能即时 / Vidu q3-pro 强制开声 / GPT 透明固定 PNG），
  // 规则收口在 shared/generation-params/lib/normalizeParams；UI 侧禁用项同源（disabledOptionsForVideo）。
  const { params: baseParams, setParams: baseSetParams, selectedModel: baseSelectedModel } = base;
  useEffect(() => {
    baseSetParams((p) => normalizeParams(baseSelectedModel, p));
  }, [baseSelectedModel, baseParams, baseSetParams]);

  const policy = deriveT2VModelPolicy({
    selectedModel: base.selectedModel,
    params: base.params,
    videoAssetId,
  });
  const supportsRefMediaUrls = policy.supportsRefMediaUrls;
  const referenceMediaError = getRequiredReferenceMediaError(
    base.selectedModel,
    base.inputAssetIds,
    videoAssetId,
  );

  const videoParamsValue: VideoParamsValue = {
    params: base.params,
    seed: base.seed,
    negativePrompt,
    multiShot: { show: showMultiShot, enabled: multiShotEnabled, shots },
    videoAssetId,
  };
  // videoAssetId 是只读上下文，不在这里派发（素材由视频槽 / 参考媒体区的选择器维护）。
  function setVideoParamsValue(next: VideoParamsValue) {
    if (next.params !== base.params) base.setParams(next.params);
    if (next.seed !== base.seed) base.setSeed(next.seed);
    if (next.negativePrompt !== negativePrompt) setNegativePrompt(next.negativePrompt);
    if (next.multiShot.show !== showMultiShot) setShowMultiShot(next.multiShot.show);
    if (next.multiShot.enabled !== multiShotEnabled) setMultiShotEnabled(next.multiShot.enabled);
    if (next.multiShot.shots !== shots) setShots(next.multiShot.shots);
  }

  return {
    ...base,
    policy,
    referenceMediaError,
    referenceVideoCheckError: referenceVideoCheck.error,
    showRefMedia,
    setShowRefMedia,
    supportsRefMediaUrls,
    negativePrompt,
    setNegativePrompt,
    showMultiShot,
    setShowMultiShot,
    multiShotEnabled,
    setMultiShotEnabled,
    shots,
    setShots,
    videoAssetId,
    setVideoAssetId,
    videoDurationSeconds,
    setVideoDurationSeconds,
    audioAssetId,
    setAudioAssetId,
    videoParamsValue,
    setVideoParamsValue,
  };
}
