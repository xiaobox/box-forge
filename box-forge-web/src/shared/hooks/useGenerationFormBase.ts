import { READ_IMAGE_SOURCE, referenceImageMetadataOptions } from "./referenceImageMetadata";
import { useReferenceImageChecks } from "./useReferenceImageChecks";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createGeneration,
  listModels,
  type Generation,
  type ModelInfo,
} from "../../features/text-to-video/api";
import { modelsQueryKey } from "../../features/text-to-image/api";
import { useAuthStore } from "../../features/auth/store";
import {
  getAssetDownloadUrl,
  prepareInputImageUploads,
} from "../../features/image-to-video/api";
import {
  DEFAULT_IMAGE_UPLOAD_MAX_BYTES,
  type ImageInputConstraints,
  validateImageMetadata,
} from "../../features/image-to-video/lib/imageUploadLimits";
import type { ReuseAdjustment } from "../../lib/types";
import { countUnicodeCodePoints } from "../../lib/textLength";
import { getSeedValidationError } from "../../lib/seed";
import { ApiError } from "../../lib/api";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { isSelectableModel } from "../components/forge";
import {
  getGenerationById,
  probeLiveAssetIds,
} from "../../features/reuse-generation/api";
import {
  reconcileReuse,
  type ReconcileResult,
} from "../../features/reuse-generation/reconcileReuse";
import {
  computeSlotRanges,
  deriveDefaultParams,
  reshapeToCapacity,
  slotCapacity,
  splitSeedFromParams,
} from "./generationFormState";

/** caller 拼出的最终 createGeneration payload；返回 string 视为 error (走 setError + early return)。 */
export type SubmitPayloadOrError =
  | Parameters<typeof createGeneration>[0]
  | string;

export type ImageDimensionMeta = { width?: number | null; height?: number | null };

/** 提交前逐张参考图校验（拿到 metadata 后调用），返回 string 即拦截。
 *  模型专属规则（如 Sora2 尺寸）由 caller 注入，base 不认识任何模型名。 */
export type AssetSubmitGuard = (ctx: {
  selectedModel: ModelInfo | undefined;
  params: Record<string, string | number | boolean>;
  position: number;
  meta: ImageDimensionMeta;
}) => string | null;

/** 首尾两张参考图配对校验（选图即时 + 提交前复核共用）。`applies` 限定哪些模型需要
 *  取 metadata，避免对无关双槽模型多发请求。 */
export type AssetPairGuard = {
  applies: (model: ModelInfo | undefined) => boolean;
  check: (first: ImageDimensionMeta, tail: ImageDimensionMeta) => string | null;
};

interface BaseParams {
  onCreated: (g: Generation) => void;
  initialPrompt: string;
  isGenerating: boolean;
  /** 复用历史 generation 时传入；hook 内部 fetch + reconcile + 一次性应用到表单 state。 */
  reuseFromGenerationId?: string;
  /** 每次用户显式触发「再次生成」时递增；同一个 generation id 也要能重新回填。 */
  reuseRequestKey?: number;
  /** 决定 allModels 过滤 (t2i: kind === text_to_image；t2v: kind ∈ {t2v, i2v})。 */
  modelFilter: (m: ModelInfo) => boolean;
  /** reuseQuery 时给 probeLiveAssetIds 加额外 ids (t2v 用，加 params.video_asset_id)。 */
  reuseExtraProbeIds?: (snap: Generation) => string[];
  /** selectedModel reset effect 在所有 base setState 之后调用 (caller reset extra state)。
   *  对应原代码 useEffect [selectedModel] 默认 init 分支末尾。 */
  onSelectedModelReset?: (model: ModelInfo) => void;
  /** reuse-apply effect 在 base setPrompt/setParams/setInputAssetIds 等之后调用一次。
   *  sameModel=true: selectedModel 已对应 result.modelId，callback 可直接读 derived
   *  sameModel=false: pendingRef 已设 (model 切换会触发 reset effect)，
   *    caller 应在自己的 onSelectedModelReset 内消费自己的 pending state */
  onApplyReuse?: (
    snap: Generation,
    live: Set<string>,
    sameModel: boolean,
    result: ReconcileResult,
  ) => void;
  /** handleSubmit pre-validate：返回 string 则 setError + early return。
   *  t2i 死亡组合走这里。 */
  submitGuard?: (state: {
    modelId: string;
    params: Record<string, string | number | boolean>;
    selectedModel: ModelInfo;
  }) => string | null;
  /** 提交前逐张参考图的模型专属校验（t2v：Sora2 尺寸）。 */
  assetSubmitGuard?: AssetSubmitGuard;
  /** 首尾两图配对校验（t2v：Vidu 首尾帧），选图即时 + 提交前复核共用。 */
  assetPairGuard?: AssetPairGuard;
  /** 必填：caller 把 base state 拼成最终 createGeneration payload。
   *  返回 string 视为错误 (同 submitGuard 走 setError + early return)。 */
  buildSubmitPayload: (state: {
    prompt: string;
    params: Record<string, string | number | boolean>;
    inputAssetIds: (string | null)[];
    selectedModel: ModelInfo;
    seed: string;
  }) => SubmitPayloadOrError;
  /** 默认 false (主 prompt 必须非空)。t2v multi-shot active 时 caller 传 () => true
   *  允许空主 prompt 提交 —— multi_prompt 接管。 */
  submitAllowsEmptyPrompt?: () => boolean;
  /** 默认 false。当上游完全忽略 top-level prompt 时跳过其长度校验。
   *  与 allow-empty 分开：例如 LipSync 音频模式允许空文本，但用户真的
   *  填了文本时仍需执行模型长度合同。 */
  submitIgnoresPrompt?: () => boolean;
}

/**
 * t2i / t2v 共享的 form-state hook。承接 100% 同构的 state + effects + handlers shell：
 * - prompt / modelId / params / seed / inputAssetIds 等核心 state
 * - modelsQuery + compatibleModels + selectedModel 计算
 * - reuseQuery (含 reconcileReuse 接入 + sameModel/换模型 两路 apply)
 * - selectedModel reset effect (默认值初始化 + reuse pending consume)
 * - inputAssetIds 长度同步 / slotRanges / pasteImages / setAssetAt
 * - handleSubmit shell (调 submitGuard + buildSubmitPayload)
 * - handleKeyDown shell (⌘+Enter 提交,可被 caller override)
 *
 * caller 通过 7 个 extension callback 注入自己的 extra state / payload 拼装 / 校验。
 * 详见 接口约定。
 */
export function useGenerationFormBase({
  onCreated,
  initialPrompt,
  isGenerating,
  reuseFromGenerationId,
  reuseRequestKey,
  modelFilter,
  reuseExtraProbeIds,
  onSelectedModelReset,
  onApplyReuse,
  submitGuard,
  assetSubmitGuard,
  assetPairGuard,
  buildSubmitPayload,
  submitAllowsEmptyPrompt,
  submitIgnoresPrompt,
}: BaseParams) {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const modelsQuery = useQuery({
    queryKey: modelsQueryKey(user),
    queryFn: listModels,
  });
  const reuseQuery = useQuery({
    queryKey: ["generation-reuse", reuseFromGenerationId, reuseRequestKey],
    queryFn: async () => {
      if (!reuseFromGenerationId) throw new Error("no reuse id");
      const snap = await getGenerationById(reuseFromGenerationId);
      const baseIds = snap.input_asset_ids ?? [];
      const extraIds = reuseExtraProbeIds?.(snap) ?? [];
      const live = await probeLiveAssetIds([...baseIds, ...extraIds]);
      return { snap, live };
    },
    enabled: !!reuseFromGenerationId,
    staleTime: Infinity,
  });
  const reusePendingRef = useRef<{
    generationId: string;
    requestKey: number | undefined;
    modelId: string;
    params: Record<string, string | number | boolean>;
    inputAssetIds: (string | null)[];
  } | null>(null);
  // 记录上次 applied 的 reuse command；只看 id 不够，因为用户可能手动改表单后
  // 再点同一个作品的「再次生成」，这也必须重新覆盖回历史参数。
  const lastAppliedReuseRef = useRef<{ id: string; key: number | undefined } | null>(null);
  const [reuseAdjustments, setReuseAdjustments] = useState<ReuseAdjustment[]>([]);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [modelId, setModelId] = useState("");
  const [params, setParams] = useState<Record<string, string | number | boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [inputAssetIds, setInputAssetIds] = useState<(string | null)[]>([]);
  const [inputAssetPairError, setInputAssetPairError] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  // 随机种子用十进制字符串保存，避免完整 int64 经过 JavaScript Number 丢精度；
  // 仅 supports_seed=true 显示。空字符串 = 不传 → 上游随机。
  const [seed, setSeed] = useState("");

  // callback ref pattern: 7 个 extension callback 都不放进 effect deps,否则
  // caller 每 render 新建 inline callback → effect 重跑 → setState → re-render
  // → infinite loop (实测 OOM)。effect 通过 ref.current 拿 latest closure。
  const onSelectedModelResetRef = useRef(onSelectedModelReset);
  const onApplyReuseRef = useRef(onApplyReuse);
  useEffect(() => {
    onSelectedModelResetRef.current = onSelectedModelReset;
    onApplyReuseRef.current = onApplyReuse;
  });

  const allModels = useMemo(
    () =>
      modelsQuery.data?.filter(
        (m) => modelFilter(m) && isSelectableModel(m.model_id),
      ) ?? [],
    [modelsQuery.data, modelFilter],
  );

  const refOnlyFilter = showPicker;

  const compatibleModels = useMemo(
    () =>
      refOnlyFilter
        ? allModels.filter((m) => m.image_input_slots.length > 0)
        : allModels,
    [allModels, refOnlyFilter],
  );

  const selectedModel: ModelInfo | undefined = useMemo(
    () => compatibleModels.find((m) => m.model_id === modelId),
    [compatibleModels, modelId],
  );

  const slots = selectedModel?.image_input_slots ?? [];
  const firstSelectedAssetId = inputAssetIds[0] ?? null;
  const tailSelectedAssetId = inputAssetIds[1] ?? null;

  const pairGuardApplies = assetPairGuard?.applies(selectedModel) ?? false;
  useEffect(() => {
    setInputAssetPairError(null);
    if (!pairGuardApplies || !assetPairGuard || !firstSelectedAssetId || !tailSelectedAssetId) {
      return;
    }
    const pairGuard = assetPairGuard;
    let cancelled = false;
    void Promise.all(
      [firstSelectedAssetId, tailSelectedAssetId].map((assetId) =>
        queryClient.fetchQuery({
          queryKey: ["asset-download-url", assetId],
          queryFn: () => getAssetDownloadUrl(assetId),
          staleTime: 5 * 60 * 1000,
        }),
      ),
    )
      .then(([first, tail]) => {
        if (cancelled) return;
        setInputAssetPairError(
          pairGuard.check(
            { width: first.width, height: first.height },
            { width: tail.width, height: tail.height },
          ),
        );
      })
      .catch(() => {
        // 即时提示 best-effort；提交前复核仍会返回明确的 metadata 加载错误。
      });
    return () => {
      cancelled = true;
    };
  }, [pairGuardApplies, firstSelectedAssetId, tailSelectedAssetId, queryClient, assetPairGuard]);

  useEffect(() => {
    if (compatibleModels.length === 0) {
      if (modelId) setModelId("");
      return;
    }
    const stillCompatible = compatibleModels.some((m) => m.model_id === modelId);
    if (!stillCompatible) {
      setModelId(compatibleModels[0].model_id);
    }
  }, [compatibleModels, modelId]);

  const totalSlotCapacity = useMemo(() => slotCapacity(slots), [slots]);

  useEffect(() => {
    setInputAssetIds((prev) => reshapeToCapacity(prev, totalSlotCapacity));
  }, [totalSlotCapacity]);

  const slotRanges = useMemo(() => computeSlotRanges(slots), [slots]);

  const constraintsByPosition = useMemo(() => {
    const out = new Map<number, ImageInputConstraints>();
    slotRanges.forEach((range, i) => {
      const slot = slots[i];
      const constraints: ImageInputConstraints = {
        maxBytes: slot?.max_bytes ?? DEFAULT_IMAGE_UPLOAD_MAX_BYTES,
        maxBytesSource:
          slot?.max_bytes_source ?? (slot?.max_bytes == null ? "platform" : "model"),
        allowedMimeTypes: slot?.allowed_mime_types,
        minWidth: slot?.min_width,
        minHeight: slot?.min_height,
        maxWidth: slot?.max_width,
        maxHeight: slot?.max_height,
        minAspectRatio: slot?.min_aspect_ratio,
        maxAspectRatio: slot?.max_aspect_ratio,
      };
      for (let pos = range.start; pos < range.end; pos++) {
        out.set(pos, constraints);
      }
    });
    return out;
  }, [slotRanges, slots]);

  const referenceImageChecks = useReferenceImageChecks(inputAssetIds, constraintsByPosition);

  const slotLabelByPosition = useMemo(() => {
    const out = new Map<number, string>();
    slotRanges.forEach((range, i) => {
      const label = slots[i]?.label ?? "参考图";
      for (let pos = range.start; pos < range.end; pos++) {
        out.set(pos, label);
      }
    });
    return out;
  }, [slotRanges, slots]);

  // reset effect ←—→ reuse-apply effect 协作：apply 设 reusePendingRef，
  // 然后 setModelId 触发本 effect；本 effect 检测 ref 匹配则 consume + null。
  // 默认 init 分支也清 ref（防御 modelId 被 filter 排除的 race）。
  useEffect(() => {
    if (!selectedModel) return;
    const pending = reusePendingRef.current;
    if (pending && pending.modelId === selectedModel.model_id) {
      // seed 抽成独立 state（PromptForm 的 seed input 读它，不是 params.seed）
      const { seed: pendingSeed, params: pendingParams } = splitSeedFromParams(pending.params);
      setSeed(pendingSeed);
      setParams(pendingParams);
      // pending.inputAssetIds 长度 = source generation 张数,与当前 model 容量可能不同;必须
      // reshape 否则回填不全 / 残留 stale id（2026-05-25 用户反馈"再次生成回填不全"的根因）。
      // reshape effect 会先跑,但本 effect 直接 setInputAssetIds 覆盖它,故这里自己再 reshape 一次。
      setInputAssetIds(reshapeToCapacity(pending.inputAssetIds, slotCapacity(slots)));
      lastAppliedReuseRef.current = {
        id: pending.generationId,
        key: pending.requestKey,
      };
      reusePendingRef.current = null;
      // caller 各自 reset / 回填 extra state (t2v 消费自己的 pending ref 回填 video/refMedia)
      onSelectedModelResetRef.current?.(selectedModel);
      return;
    }
    // 每个 chip 字段的默认：优先 default_params[k]（须命中 opts），否则 opts[0]。
    setParams(deriveDefaultParams(selectedModel));
    setSeed("");
    // 防御：清 stale pending（reuse 应用阶段如果 modelId 被 filter 排除导致进了默认分支，
    // 旧 pending 会卡住后续 reuse cycle）。消费失败也必须记 lastApplied —— 否则
    // reuse-apply effect 看到 pending 空 + lastApplied 不匹配会重新 apply，
    // 与 auto-select effect 互踢成无限 setState 循环（页面冻结）。
    if (pending) {
      lastAppliedReuseRef.current = {
        id: pending.generationId,
        key: pending.requestKey,
      };
      reusePendingRef.current = null;
    }
    // caller 各自 reset extra state
    onSelectedModelResetRef.current?.(selectedModel);
  }, [selectedModel]);

  useEffect(() => {
    if (!reuseQuery.data || !modelsQuery.data) return;
    if (reusePendingRef.current) return; // pending application in-flight
    if (!reuseFromGenerationId) return; // 防御：reuseQuery.enabled 已 gate，但兜底
    const lastApplied = lastAppliedReuseRef.current;
    if (
      lastApplied?.id === reuseFromGenerationId &&
      lastApplied.key === reuseRequestKey
    ) {
      return; // 此 reuse command 已 applied
    }
    const { snap, live } = reuseQuery.data;
    // 复用与初次选择共用页面可选模型，暂不应用「只看支持参考图」。
    const pageKind = allModels[0]?.kind;
    const result = reconcileReuse(snap, allModels, live, { pageKind });
    if (result.adjustments.some((a) => a.kind === "kind_mismatch")) {
      setReuseAdjustments(result.adjustments);
      lastAppliedReuseRef.current = {
        id: reuseFromGenerationId,
        key: reuseRequestKey,
      };
      return;
    }
    if (!result.modelId) return;
    // 双保险：reconcile 用的是未过滤集合，目标 model 可能被「只看支持参考图」
    // (refOnlyFilter) 排除。此时不能 setModelId —— auto-select effect 会立刻改回
    // compatibleModels[0]，selectedModel reset effect 清掉 pending，本 effect 再跑
    // 又重新 apply，形成无限 setState 循环。改为不回填 + 给用户可见提示 + 记 applied。
    if (!compatibleModels.some((m) => m.model_id === result.modelId)) {
      setReuseAdjustments([{ kind: "model_filtered", original: result.modelId }]);
      lastAppliedReuseRef.current = {
        id: reuseFromGenerationId,
        key: reuseRequestKey,
      };
      return;
    }
    setReuseAdjustments(result.adjustments);
    setPrompt(result.prompt);
    const sameModel = result.modelId === modelId;
    if (sameModel) {
      // 同模型 re-navigation：setModelId 是 no-op，selectedModel effect 不会重跑
      // 不能走 reusePendingRef → 直接 apply params + inputAssetIds
      reusePendingRef.current = null; // 显式清，文档化 invariant
      const { seed: sameSeed, params: sameParams } = splitSeedFromParams(result.params);
      setSeed(sameSeed);
      setParams(sameParams);
      // totalSlotCapacity 没变 → reshape effect 不会自动跑，必须自己 reshape
      setInputAssetIds(reshapeToCapacity(result.inputAssetIds, totalSlotCapacity));
    } else {
      // 换模型：走 pending ref，由 selectedModel reset effect 消费（覆盖默认 init）
      reusePendingRef.current = {
        generationId: reuseFromGenerationId,
        requestKey: reuseRequestKey,
        modelId: result.modelId,
        params: result.params,
        inputAssetIds: result.inputAssetIds,
      };
      setModelId(result.modelId);
    }
    if (sameModel) {
      lastAppliedReuseRef.current = {
        id: reuseFromGenerationId,
        key: reuseRequestKey,
      };
    }
    // caller 接管 extra reuse 字段 (t2v 的 video / refMedia)
    onApplyReuseRef.current?.(snap, live, sameModel, result);
  }, [
    reuseQuery.data,
    modelsQuery.data,
    reuseFromGenerationId,
    reuseRequestKey,
    modelId,
    totalSlotCapacity,
    allModels,
    compatibleModels,
  ]);

  useEffect(() => {
    if (initialPrompt) setPrompt(initialPrompt);
  }, [initialPrompt]);

  const inFlightRef = useRef(false);

  const mutation = useMutation({
    mutationFn: createGeneration,
    onSuccess: (gen) => onCreated(gen),
    onError: (e: Error) => {
      setError(e.message);
      // 后端并发上限 409：把本地在途计数校准到服务端（CTA 随即锁上）。
      if (e instanceof ApiError && e.status === 409) {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inFlightGenerations.key });
      }
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const missingRequiredLabels = slots
    .map((s, i) => {
      if (!s.required) return null;
      const r = slotRanges[i];
      const sliced = r ? inputAssetIds.slice(r.start, r.end) : [];
      const hasAny = sliced.some((x) => Boolean(x));
      return hasAny ? null : s.label;
    })
    .filter((x): x is string => x !== null);

  async function validateSelectedInputAssets(
    submittedAssetIds: readonly string[],
  ): Promise<string | null> {
    const submitted = new Set(
      submittedAssetIds.filter(
        (id) => id && id !== "00000000-0000-0000-0000-000000000000",
      ),
    );
    if (submitted.size === 0) return null;
    const metadataByPosition = new Map<number, ImageDimensionMeta>();
    for (let pos = 0; pos < inputAssetIds.length; pos++) {
      const assetId = inputAssetIds[pos];
      if (!assetId || assetId === "00000000-0000-0000-0000-000000000000") continue;
      if (!submitted.has(assetId)) continue;
      const constraints = constraintsByPosition.get(pos);
      if (!constraints) continue;
      let meta;
      try {
        meta = await queryClient.fetchQuery({
          queryKey: ["asset-download-url", assetId],
          queryFn: () => getAssetDownloadUrl(assetId),
          staleTime: 5 * 60 * 1000,
        });
      } catch {
        return "参考图信息加载失败，请稍后重试";
      }
      if (meta.mime_type === "image/tiff") {
        try {
          const authoritative = await queryClient.fetchQuery(referenceImageMetadataOptions(assetId, undefined, READ_IMAGE_SOURCE));
          meta = {...meta,...authoritative};
        } catch { return "参考图检查失败，请重新检查"; }
      }
      const label = slotLabelByPosition.get(pos) ?? "参考图";
      metadataByPosition.set(pos, {
        width: meta.width,
        height: meta.height,
      });
      const guardError = assetSubmitGuard?.({
        selectedModel,
        params,
        position: pos,
        meta: { width: meta.width, height: meta.height },
      });
      if (guardError) return guardError;
      const error = validateImageMetadata(
        {
          mimeType: meta.mime_type,
          sizeBytes: meta.size_bytes,
          width: meta.width,
          height: meta.height,
        },
        constraints,
        label,
      );
      if (error) return error;
    }
    if (!assetPairGuard?.applies(selectedModel)) return null;
    const first = metadataByPosition.get(0);
    const tail = metadataByPosition.get(1);
    if (!first || !tail) return null;
    return assetPairGuard.check(first, tail);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (inFlightRef.current || mutation.isPending || isGenerating) return;
    if (!modelId || !selectedModel) return;
    const allowEmpty = (submitAllowsEmptyPrompt?.() ?? false) || (selectedModel?.allows_image_only === true && inputAssetIds.some(Boolean));
    const ignoresPrompt = submitIgnoresPrompt?.() ?? false;
    if (!allowEmpty && !prompt.trim()) return;
    // 缺 metadata 时 fail closed；后端 ModelInfoOut 已将字段设为必填。
    const effectivePromptMax = selectedModel.prompt_max_length ?? 0;
    if (!ignoresPrompt && countUnicodeCodePoints(prompt.trim()) > effectivePromptMax) return;
    if (selectedModel.supports_seed === true) {
      const seedError = getSeedValidationError(
        seed,
        selectedModel.seed_min,
        selectedModel.seed_max,
      );
      if (seedError) {
        setError(seedError);
        return;
      }
    }
    if (referenceImageChecks.error) { setError(referenceImageChecks.error); return; }
    if (missingRequiredLabels.length > 0) {
      setError(`请上传：${missingRequiredLabels.join(" / ")}`);
      return;
    }
    const guardErr = submitGuard?.({ modelId, params, selectedModel });
    if (guardErr) {
      setError(guardErr);
      return;
    }
    inFlightRef.current = true;
    const payload = buildSubmitPayload({
      prompt,
      params,
      inputAssetIds,
      selectedModel,
      seed,
    });
    if (typeof payload === "string") {
      setError(payload);
      inFlightRef.current = false;
      return;
    }
    const assetErr = await validateSelectedInputAssets(payload.input_asset_ids ?? []);
    if (assetErr) {
      setError(assetErr);
      inFlightRef.current = false;
      return;
    }
    mutation.mutate(payload);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      const allowEmpty = (submitAllowsEmptyPrompt?.() ?? false) || (selectedModel?.allows_image_only === true && inputAssetIds.some(Boolean));
      const ignoresPrompt = submitIgnoresPrompt?.() ?? false;
      const hasPromptOrAllowEmpty = allowEmpty || Boolean(prompt.trim());
      const effectivePromptMax = selectedModel?.prompt_max_length;
      if (
        !mutation.isPending &&
        hasPromptOrAllowEmpty &&
        modelId &&
        effectivePromptMax !== undefined &&
        (ignoresPrompt || countUnicodeCodePoints(prompt.trim()) <= effectivePromptMax)
      ) {
        handleSubmit(e as unknown as React.FormEvent);
      }
    }
  }

  function setAssetAt(index: number, assetId: string | null) {
    setError(null);
    setInputAssetIds((prev) => {
      const next = [...prev];
      next[index] = assetId;
      return next;
    });
  }

  function setSliceAt(start: number, end: number, slice: (string | null)[]) {
    setInputAssetIds((prev) => {
      const next = [...prev];
      for (let i = 0; i < end - start; i++) {
        next[start + i] = slice[i] ?? null;
      }
      return next;
    });
  }

  function toggleRefFilter() {
    setShowPicker((v) => !v);
  }

  const showSlotPickers = slots.length > 0;

  // 全局 ⌘V 粘贴：把多张图按序塞进首个空槽（跨 slot range）。
  const inputAssetIdsRef = useRef(inputAssetIds);
  useEffect(() => {
    inputAssetIdsRef.current = inputAssetIds;
  }, [inputAssetIds]);

  const pasteImages = useCallback(
    async (files: File[]) => {
      if (!showSlotPickers || slotRanges.length === 0 || files.length === 0) return;
      const current = inputAssetIdsRef.current;
      const emptyPositions: number[] = [];
      for (const r of slotRanges) {
        for (let i = r.start; i < r.end; i++) {
          if (current[i] == null) emptyPositions.push(i);
        }
      }
      if (emptyPositions.length === 0) {
        setError("参考图槽位已满");
        return;
      }
      setError(null);
      const valid: Array<{ file: File; constraints: ImageInputConstraints }> = [];
      for (const file of files) {
        if (valid.length >= emptyPositions.length) break;
        const constraints =
          constraintsByPosition.get(emptyPositions[valid.length]) ?? {
            maxBytes: DEFAULT_IMAGE_UPLOAD_MAX_BYTES,
            maxBytesSource: "platform",
          };
        valid.push({ file, constraints });
      }
      let uploads;
      try { uploads = await prepareInputImageUploads(valid, {queryClient}); }
      catch (e) { setError((e as Error).message); return; }
      for (let i = 0; i < uploads.length; i++) {
        try {
          const r = await uploads[i]();
          setAssetAt(emptyPositions[i], r.asset_id);
        } catch (e) {
          setError((e as Error).message);
          break;
        }
      }
    },
    [showSlotPickers, slotRanges, constraintsByPosition, queryClient],
  );

  const dismissAdjustments = useCallback(() => {
    setReuseAdjustments([]);
  }, []);

  return {
    prompt,
    setPrompt,
    modelId,
    setModelId,
    params,
    setParams,
    error,
    setError,
    inputAssetPairError,
    inputAssetIds,
    setInputAssetIds,
    selectedModel,
    compatibleModels,
    slots,
    slotRanges,
    refOnlyFilter,
    showSlotPickers,
    seed,
    setSeed,
    mutation,
    inFlightRef,
    missingRequiredLabels,
    handleSubmit,
    handleKeyDown,
    setAssetAt,
    setSliceAt,
    toggleRefFilter,
    pasteImages,
    referenceImageChecks,
    reuseAdjustments,
    dismissAdjustments,
  };
}
