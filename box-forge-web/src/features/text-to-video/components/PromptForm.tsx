import { useEffect, useRef } from "react";
import { AlertTriangle, Flame, KeyboardIcon } from "lucide-react";
import type { Generation } from "../api";
import { countUnicodeCodePoints } from "../../../lib/textLength";
import { Button, ModelInfoCard, ModelSelector, RefFilterToggle, SectionLabel, Tag, Textarea } from "../../../shared/components/forge";
import { InputAssetPicker } from "../../image-to-video/components/InputAssetPicker";
import { InputAudioPicker } from "../../image-to-video/components/InputAudioPicker";
import { InputVideoPicker } from "../../image-to-video/components/InputVideoPicker";
import { MultiAssetPicker } from "../../image-to-video/components/MultiAssetPicker";
import { useGlobalImagePaste } from "../../../shared/hooks/useGlobalImagePaste";
import { useT2VForm } from "../hooks/useT2VForm";
import { isSora2I2V, videoSlotPickerKey } from "../lib/modelPolicy";
import { VideoParamChips } from "../../../shared/generation-params/video/VideoParamChips";
import { VideoNegativePrompt } from "../../../shared/generation-params/video/VideoNegativePrompt";
import { negativePromptOverLimit } from "../../../shared/generation-params/lib/negativePrompt";
import { VideoReferenceToggles } from "../../../shared/generation-params/video/VideoReferenceToggles";
import { VideoMultiShot } from "../../../shared/generation-params/video/VideoMultiShot";
import { ReuseAdjustments } from "../../reuse-generation/components/ReuseAdjustments";
import { useReuseCommandFromUrl } from "../../reuse-generation/useReuseCommandFromUrl";
import { useEditAssetCommandFromUrl } from "../../reuse-generation/useEditAssetCommandFromUrl";
import { ReferenceMediaSection } from "./ReferenceMediaSection";
import { ProjectContextPicker, useProjectContext } from "../../shared/project-context";
import { GenerationCtaBar } from "../../../shared/generations/GenerationCtaBar";

interface Props {
  onCreated: (g: Generation) => void;
  initialPrompt?: string;
  /** 当前是否有正在跑的 generation。worker 异步出视频期间按钮要 disable。 */
  isGenerating?: boolean;
  /** 进入页面时已携带的 generation id (e.g. /t2v?g=xxx，从「后台任务」「查看」跳来)。
   *  没显式 ?reuse= 时,fall back 用这个 id 触发同款 reconcile 回填,让 prompt /
   *  模型 / params / 参考图全部带回；这个 URL 由右侧 status card polling 占着,
   *  不能被表单清掉,所以 capture 后保持原样。 */
  restoreFromGenerationId?: string;
  /** 在途任务已达并发上限（spec 2026-08-27-generation-feed §4）：CTA 锁定并提示「工坊满负荷」。 */
  capacityReached?: boolean;
  /** 当前在途数 / 上限；count > 0 时在 CTA 下方渲染「N / M 炉在途」+ RunningHint。 */
  inFlight?: { count: number; limit: number };
  /** 每次变化聚焦主提示词框（炉台空炉位点击时由页面 +1）。 */
  focusPromptRequestKey?: number;
}

export function VideoPromptForm({
  onCreated,
  initialPrompt = "",
  isGenerating = false,
  restoreFromGenerationId,
  capacityReached = false,
  inFlight,
  focusPromptRequestKey,
}: Props) {
  const reuseCommand = useReuseCommandFromUrl(restoreFromGenerationId);
  const editAssetCommand = useEditAssetCommandFromUrl();
  const { selectedProjectId, setSelectedProjectId } = useProjectContext();
  const promptRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focusPromptRequestKey === undefined || focusPromptRequestKey === 0) return;
    promptRef.current?.focus();
  }, [focusPromptRequestKey]);

  const {
    prompt,
    setPrompt,
    modelId,
    setModelId,
    params,
    error,
    inputAssetPairError,
    referenceMediaError,
    referenceVideoCheckError,
    inputAssetIds,
    selectedModel,
    compatibleModels,
    slots,
    slotRanges,
    refOnlyFilter,
    showSlotPickers,
    showRefMedia,
    setShowRefMedia,
    supportsRefMediaUrls,
    policy,
    negativePrompt,
    multiShotEnabled,
    videoAssetId,
    setVideoAssetId,
    setVideoDurationSeconds,
    audioAssetId,
    setAudioAssetId,
    mutation,
    handleSubmit,
    handleKeyDown,
    setAssetAt,
    setSliceAt,
    toggleRefFilter,
    pasteImages,
    reuseAdjustments,
    dismissAdjustments,
    videoParamsValue,
    setVideoParamsValue,
  } = useT2VForm({
    onCreated,
    initialPrompt,
    isGenerating: isGenerating || capacityReached,
    reuseFromGenerationId: reuseCommand.id,
    reuseRequestKey: reuseCommand.key,
    selectedProjectId,
    editAssetId: editAssetCommand.id,
    editModelId: editAssetCommand.modelId,
    editAssetRequestKey: editAssetCommand.key,
  });

  useGlobalImagePaste(pasteImages, showSlotPickers);

  // 切上 video 时清残留参考图 (doc §3.2: 有 video 时图合计 ≤4 → 参考图槽 cap=2)。
  // 不清的话用户先填 5 张再上传 video,后 3 张仍在 state 里 submit 会被发上游,
  // backend builder cap=4 silently 砍 → 用户感知不到丢了哪 3 张。
  const refSlotIdx = slots.findIndex((s) => s.key === "reference_image");
  const refSlotRange = refSlotIdx >= 0 ? slotRanges[refSlotIdx] : null;
  const refSlotMaxOriginal =
    refSlotIdx >= 0 ? slots[refSlotIdx].max_count : 0;
  const hasVideoAsset = (selectedModel?.video_input_slots?.length ?? 0) > 0;
  // 这里仅依赖 inputAssetIds + videoAssetId 变化 (deps 不放 slotRanges/slots:
  // 它们 useMemo 稳定但 lint 友好);refSlotRange 是 closure capture。
  useEffect(() => {
    if (!hasVideoAsset || !videoAssetId || !refSlotRange) return;
    if (refSlotMaxOriginal <= 2) return;
    const overflowStart = refSlotRange.start + 2;
    const overflowEnd = refSlotRange.end;
    let hasOverflow = false;
    for (let idx = overflowStart; idx < overflowEnd; idx++) {
      if (inputAssetIds[idx]) {
        hasOverflow = true;
        break;
      }
    }
    if (hasOverflow) {
      setSliceAt(
        overflowStart,
        overflowEnd,
        Array(overflowEnd - overflowStart).fill(null),
      );
    }
  }, [
    hasVideoAsset,
    videoAssetId,
    refSlotRange,
    refSlotMaxOriginal,
    inputAssetIds,
    setSliceAt,
  ]);

  // 动态 section 编号：每个出现的 section 拿下一个序号。01=Prompt / 02=Model
  // 固定；之后参考图 / 参考视频 / 参数 / 多镜头 / ref media 按存在情况递增。
  const hasVideoSlot = policy.supportsVideoSlot;
  // Kling-O3 video toggle (spec §6.2 / §6.3): refer_type / keep_original_sound 不进
  // generic params chip(从 supported_params 排除),专门在 video section 旁渲染;且
  // 仅在用户上传了 videoAssetId 时显示(不上传 = 不需 toggle)。
  // base 模式 (refer_type=base): aspect_ratio / duration 上游忽略(doc §3.3),从
  // generic chip 也 skip,UI 显示"待编辑"hint。
  const isKlingBaseMode = policy.isKlingBaseMode;
  // wan2.7-videoedit 等「必传视频」编辑模型（policy.isEditModel，模型静态）：
  // 视频槽前置到 prompt 之前 + 编辑语气文案，与 Kling base 模式（isKlingBaseMode）
  // 互斥，两者不会同时为真。
  const isEditModel = policy.isEditModel;
  const isViduLipSync = policy.isLipSync;
  const isLipSyncAudioMode = policy.isLipSyncAudioMode;
  const isLipSyncVoiceRequired = isViduLipSync && !isLipSyncAudioMode;
  const hasLipSyncVoice =
    typeof params.voice_id === "string" && params.voice_id.trim().length > 0;
  const hasParams =
    selectedModel && Object.keys(selectedModel.supported_params).length > 0;
  const hasMultiShot = selectedModel?.supports_multi_shot === true;
  // base 模式 doc §3.2 不能配首尾帧/参考图,builder 也会丢 typed frames + 保留通用
  // 参考。视觉上直接隐藏整个图槽 section,而不是发"已忽略"banner 留 picker 视觉欺骗。
  const showImageSlots = showSlotPickers && !isKlingBaseMode;
  // 模型级字符上限由 /models metadata 动态下发；缺失时 fail closed，不保留本地供应商常量。
  // warn 阈值取 max-400 vs max*0.9 大者,避免短 limit 时太早 warn(2500-400=2100 vs
  // 2500*0.9=2250 → 2250)。spec 2026-05-26 P0 audit。
  const promptMax = selectedModel?.prompt_max_length ?? 0;
  const promptLength = countUnicodeCodePoints(prompt.trim());
  const promptWarn = Math.max(promptMax - 400, Math.floor(promptMax * 0.9));
  const promptIsIgnored = multiShotEnabled;
  const promptOverLimit = !promptIsIgnored && promptLength > promptMax;
  // 编辑模型（isEditModel）视频槽前置到 prompt 之前渲染（见下方 videoSection /
  // return JSX），编号必须跟着视觉顺序走，否则用户看到 04→01→02→03 会当 bug。
  // 非编辑路径（含 Kling base）逐字节保持原分配顺序不变 —— 两条分支各自独立
  // 递增，不共用一个 _idx，避免改一边牵动另一边（Kling base 回归测试的前提）。
  let idxPrompt: string;
  let idxModel: string;
  let idxImage: string;
  let idxVideo: string;
  let idxVoiceRef: string;
  let idxAudio: string;
  let idxParams: string;
  let idxMultiShot: string;
  let idxRefMedia: string;
  if (isEditModel) {
    let n = 0;
    idxVideo = hasVideoSlot ? String(++n).padStart(2, "0") : "";
    idxPrompt = String(++n).padStart(2, "0");
    idxModel = String(++n).padStart(2, "0");
    idxImage = showImageSlots ? String(++n).padStart(2, "0") : "";
    idxVoiceRef = policy.showsVoiceRefPicker ? String(++n).padStart(2, "0") : "";
    idxAudio = isLipSyncAudioMode ? String(++n).padStart(2, "0") : "";
    idxParams = hasParams ? String(++n).padStart(2, "0") : "";
    idxMultiShot = hasMultiShot ? String(++n).padStart(2, "0") : "";
    idxRefMedia = supportsRefMediaUrls ? String(++n).padStart(2, "0") : "";
  } else {
    idxPrompt = "01";
    idxModel = "02";
    let _idx = 2;
    idxImage = showImageSlots ? String(++_idx).padStart(2, "0") : "";
    idxVideo = hasVideoSlot ? String(++_idx).padStart(2, "0") : "";
    idxVoiceRef = policy.showsVoiceRefPicker ? String(++_idx).padStart(2, "0") : "";
    idxAudio = isLipSyncAudioMode ? String(++_idx).padStart(2, "0") : "";
    idxParams = hasParams ? String(++_idx).padStart(2, "0") : "";
    idxMultiShot = hasMultiShot ? String(++_idx).padStart(2, "0") : "";
    idxRefMedia = supportsRefMediaUrls
      ? String(++_idx).padStart(2, "0")
      : "";
  }

  // Reference video — 仅 Omni 等 video_input_slots 非空的 model。
  // section 不写 banner:VideoSlot.description (backend) 已包含 MP4/MOV/时长/
  // 大小/模式说明,InputVideoPicker 渲染时一并展示,避免双源重复。
  // 抽成变量：编辑模型（isEditModel）渲染在 prompt section 之前，其余模型
  // （含 Kling-O3 base 态）保持原位置（模型选择 + 参考图之后）。
  const videoSection = hasVideoSlot ? (
    <section>
      <SectionLabel index={idxVideo} label="参考视频 · reference video" />
      <div className="mt-3 flex flex-col gap-3">
        {(selectedModel?.video_input_slots ?? []).map((vslot) => (
          <InputVideoPicker
            key={videoSlotPickerKey(selectedModel?.model_id ?? "unknown", vslot.key)}
            selectedAssetId={videoAssetId}
            onChange={setVideoAssetId}
            onDurationChange={setVideoDurationSeconds}
            slot={vslot}
          />
        ))}
      </div>
      {isViduLipSync && (
        <p className="mt-2 text-2xs leading-relaxed text-fg-subtle">
          上传清晰正脸人物视频，建议 10-120 秒；当前支持 MP4 / MOV，≤200MB。
        </p>
      )}
      {/* Video toggle chips (spec §6.2): refer_type / keep_original_sound 仅在
         上传了视频后显示;两个字段都来自 supported_params,前述 generic loop 已
         skip,这里独享渲染。 */}
      {selectedModel && (
        <VideoReferenceToggles
          model={selectedModel}
          value={videoParamsValue}
          onChange={setVideoParamsValue}
          variant="page"
        />
      )}
      {(isKlingBaseMode || isEditModel) && (
        <p className="mt-2 inline-flex items-start gap-1.5 rounded-md border border-info/40 bg-info/10 px-2.5 py-1.5 text-2xs leading-relaxed text-info">
          <AlertTriangle size={12} strokeWidth={2} className="mt-0.5 shrink-0" />
          <span>
            {isEditModel
              ? // 有 audio_setting chip（万相）→ 指向下方选择；无（gemini-omni，
                // 实证自动保留原声 spec §6.3 #5）→ 直接说明 + 点出「继续编辑」
                // 多轮链（对话式编辑的平台化表达，出片后结果卡上有按钮）
                selectedModel?.supported_params.audio_setting
                ? "在这段视频上修改，输出保持原片时长与画幅；想保留原声可在下方选择"
                : "在这段视频上修改，输出保持原片时长与画幅、自动保留原声；出片后在作品详情里点「编辑这段视频」可一轮一轮连续修改"
              : "待编辑：在这段视频上修改，输出与原视频等长等比；时长 / 画幅 / 参考图槽已隐藏。"}
          </span>
        </p>
      )}
      {videoAssetId && import.meta.env.DEV && (
        <p className="mt-2 inline-flex items-start gap-1.5 rounded-md border border-error/40 bg-error/10 px-2.5 py-1.5 text-2xs leading-relaxed text-error">
          <AlertTriangle size={12} strokeWidth={2} className="mt-0.5 shrink-0" />
          <span>使用参考视频时，请确认模型服务能够访问素材地址。</span>
        </p>
      )}
      {videoAssetId &&
        !isViduLipSync &&
        !isKlingBaseMode &&
        Number(params.duration ?? 5) > 10 && (
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-2xs leading-relaxed text-warning">
          <AlertTriangle size={12} strokeWidth={2} className="shrink-0" />
          <span>
            参考视频时长上限 10 秒，当前选了 {String(params.duration)} 秒，
            请把下方时长 chip 改小再提交。
          </span>
        </p>
      )}
      {videoAssetId &&
        !isViduLipSync &&
        !isKlingBaseMode &&
        inputAssetIds.filter((x) => Boolean(x)).length > 4 && (
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-2xs leading-relaxed text-warning">
            <AlertTriangle
              size={12}
              strokeWidth={2}
              className="shrink-0"
            />
            <span>
              参考视频时参考图最多 4 张（当前
              {" "}{inputAssetIds.filter((x) => Boolean(x)).length} 张），请删减。
            </span>
          </p>
        )}
    </section>
  ) : null;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-7">
      <ReuseAdjustments
        adjustments={reuseAdjustments}
        onDismiss={dismissAdjustments}
      />
      {error && <Tag variant="error">{error}</Tag>}
      <ProjectContextPicker value={selectedProjectId} onChange={setSelectedProjectId} />
      {multiShotEnabled && videoAssetId && (
        <p className="inline-flex items-start gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-2xs leading-relaxed text-warning">
          <AlertTriangle size={12} strokeWidth={2} className="mt-0.5 shrink-0" />
          <span>多镜头自定义与参考视频不能同时用，请关掉其一再提交。</span>
        </p>
      )}

      {/* 编辑模型：视频槽前置到 prompt 之前，先选好要改哪段视频再写编辑指令。 */}
      {isEditModel && videoSection}

      {/* Prompt section */}
      <section>
        <SectionLabel
          index={idxPrompt}
          label={isEditModel ? "想怎么改？" : "提示词 · prompt"}
        />
        {multiShotEnabled && (
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1 text-2xs leading-relaxed text-warning">
            多镜头模式已启用：主提示词被忽略，模型按下方各分镜独立生成
          </p>
        )}
        <div className="mt-3 relative">
          <Textarea
            ref={promptRef}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              multiShotEnabled
                ? "（多镜头模式下被忽略，可在下方分镜行里写）"
                : isLipSyncAudioMode
                  ? "音频驱动时可留空；如填写，仅用于自己回看这次任务"
                : isEditModel
                  ? "例：把整段画面变成黏土动画风 / 把角色的衣服换成参考图这套"
                : showSlotPickers
                  ? "描述运动 / 镜头 — 例如：缓慢推近、风吹动头发、柔和环境光"
                  : "描述镜头、主体、节奏、氛围 — 视频慢，多想几秒值得。"
            }
            rows={5}
            required={!multiShotEnabled && !isLipSyncAudioMode}
            disabled={multiShotEnabled}
            style={{ minHeight: 140 }}
            aria-invalid={promptOverLimit || undefined}
            className={
              (promptOverLimit
                ? "border-error focus:border-error focus:ring-error/20 "
                : "") + (multiShotEnabled ? "opacity-50" : "")
            }
          />
          <div
            className={
              "pointer-events-none absolute bottom-2 right-3 select-none text-[10px] tabular " +
              (promptOverLimit
                ? "text-error"
                : promptLength >= promptWarn
                  ? "text-warning"
                  : "text-fg-subtle/80")
            }
          >
            {promptLength}/{promptMax}
            {promptOverLimit
              ? `（已超 ${promptLength - promptMax} 字，请删减后再提交）`
              : ""}
          </div>
        </div>
        {isViduLipSync && (
          <p className="mt-2 text-2xs leading-relaxed text-fg-subtle">
            {isLipSyncAudioMode
              ? "音频驱动时这里可留空；内容和音色以音频为准。"
              : "文本驱动：4-2000 字；支持 <#2#> 停顿标记。"}
          </p>
        )}
        {selectedModel && (
          <VideoNegativePrompt
            model={selectedModel}
            value={videoParamsValue}
            onChange={setVideoParamsValue}
            variant="page"
          />
        )}
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1 text-2xs text-fg-subtle">
            <KeyboardIcon size={11} strokeWidth={1.75} />
            ⌘ Enter 也能提交
          </span>
          <RefFilterToggle
            active={refOnlyFilter}
            onToggle={toggleRefFilter}
            activeLabel="显示全部视频模型"
            inactiveLabel="只看支持参考图的视频模型"
            activeTitle="已筛选到支持参考图的视频模型，点击恢复全部"
            inactiveTitle="只看支持参考图 / 图驱动的视频模型"
          />
        </div>
      </section>

      {/* Model section */}
      <section>
        <SectionLabel index={idxModel} label="模型 · model" />
        <div className="mt-3">
          <ModelSelector
            models={compatibleModels}
            value={modelId}
            onChange={setModelId}
            kind={["text_to_video", "image_to_video"]}
          />
        </div>
        {selectedModel && <ModelInfoCard model={selectedModel} />}
      </section>

      {/* Reference images — 选了带 slot 的模型才出现 */}
      {showImageSlots && (
        <section>
          <SectionLabel index={idxImage} label="参考图 · reference image" />
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-2xs text-fg-subtle">
            在页面任意位置按
            <kbd className="rounded bg-surface-3/70 px-1 py-px font-mono text-[10px] text-fg-muted">
              ⌘V
            </kbd>
            <span>/</span>
            <kbd className="rounded bg-surface-3/70 px-1 py-px font-mono text-[10px] text-fg-muted">
              Ctrl V
            </kbd>
            直接粘贴 · 或拖拽 / 点击空槽上传
          </p>
          {isSora2I2V(selectedModel) && (
            <p className="mt-2 flex items-start gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-2xs leading-relaxed text-warning">
              <AlertTriangle
                size={12}
                strokeWidth={2}
                className="mt-0.5 shrink-0"
              />
              <span>
                Sora 2 要求参考图分辨率与所选输出尺寸完全一致（
                {String(
                  params.size ??
                    selectedModel.supported_params.size?.[0] ??
                    "720×1280",
                ).replace("x", "×")}
                ）。尺寸不一致会被拒绝，请先裁剪到目标尺寸再上传。
              </span>
            </p>
          )}
          <div className="mt-3 flex flex-col gap-3">
            {slots.map((slot, i) => {
              const range = slotRanges[i];
              if (!range) return null;
              // 动态 cap (Kling-O3 doc §3.2: 有 video 时图片合计 ≤4,无 video ≤7)。
              // 首/尾各占 1 槽 (max=1),参考图槽 hasVideo 时 cap=2 (1+1+2=4),
              // 否则 cap=5 (1+1+5=7)。前端 UI 反馈与 backend builder cap 一致,
              // 用户不再"无感"地传超额图被 silently 砍。
              const baseMax = Math.max(1, slot.max_count);
              const isReferenceImageSlot = slot.key === "reference_image";
              const effectiveMax =
                isReferenceImageSlot && hasVideoSlot && videoAssetId
                  ? Math.min(baseMax, 2)
                  : baseMax;
              if (effectiveMax === 1) {
                return (
                  <InputAssetPicker
                    key={slot.key}
                    selectedAssetId={inputAssetIds[range.start] ?? null}
                    onChange={(id) => setAssetAt(range.start, id)}
                    slot={{
                      label: slot.label,
                      required: slot.required,
                      description: slot.description,
                      maxBytes: slot.max_bytes,
                      maxBytesSource: slot.max_bytes_source,
                      allowedMimeTypes: slot.allowed_mime_types,
                      minWidth: slot.min_width,
                      minHeight: slot.min_height,
                      maxWidth: slot.max_width,
                      maxHeight: slot.max_height,
                      minAspectRatio: slot.min_aspect_ratio,
                      maxAspectRatio: slot.max_aspect_ratio,
                    }}
                  />
                );
              }
              return (
                <MultiAssetPicker
                  key={slot.key}
                  selectedAssetIds={inputAssetIds.slice(
                    range.start,
                    range.start + effectiveMax,
                  )}
                  onChange={(next) =>
                    setSliceAt(range.start, range.start + effectiveMax, next)
                  }
                  slot={{
                    label: slot.label,
                    required: slot.required,
                    description: slot.description,
                    maxCount: effectiveMax,
                    maxBytes: slot.max_bytes,
                    maxBytesSource: slot.max_bytes_source,
                    allowedMimeTypes: slot.allowed_mime_types,
                    minWidth: slot.min_width,
                    minHeight: slot.min_height,
                    maxWidth: slot.max_width,
                    maxHeight: slot.max_height,
                    minAspectRatio: slot.min_aspect_ratio,
                    maxAspectRatio: slot.max_aspect_ratio,
                  }}
                />
              );
            })}
          </div>
          {inputAssetPairError && (
            <p
              role="alert"
              className="mt-3 inline-flex items-start gap-1.5 rounded-md border border-error/40 bg-error/10 px-2.5 py-2 text-2xs leading-relaxed text-error"
            >
              <AlertTriangle size={12} strokeWidth={2} className="mt-0.5 shrink-0" />
              <span>{inputAssetPairError}</span>
            </p>
          )}
          {isViduLipSync && (
            <p className="mt-2 text-2xs leading-relaxed text-fg-subtle">
              多人脸时上传目标人物清晰正脸；单人视频可不传。
            </p>
          )}
          {policy.showsMediaRefHint && (
            <p className="mt-2 text-2xs leading-relaxed text-fg-subtle">
              描述里可以用 Image 1、Video 1 指代第几张参考图 / 参考视频（英文写法，数字与单词间留空格）
            </p>
          )}
        </section>
      )}

      {/* 编辑模型已把这个 section 前置到 prompt 之前渲染，这里只负责其余模型
         （含 Kling-O3 base 态）的原位置。 */}
      {!isEditModel && videoSection}

      {policy.showsVoiceRefPicker && (
        <section>
          <SectionLabel index={idxVoiceRef} label="主角色声音 · voice" />
          <p className="mt-1.5 text-2xs leading-relaxed text-fg-subtle">
            可选；1 - 10 秒 WAV / MP3。给一段角色声线（语音生成模块的作品就行），视频里的主要角色会用这个声音说话。
          </p>
          <div className="mt-3">
            <InputAudioPicker
              selectedAssetId={audioAssetId}
              onChange={setAudioAssetId}
              enableGeneratedAudioPick
              candidateConstraints={{ maxDurationSeconds: 10, maxBytes: 15 * 1024 * 1024 }}
            />
          </div>
        </section>
      )}

      {isLipSyncAudioMode && (
        <section>
          <SectionLabel index={idxAudio} label="驱动音频 · audio" />
          <p className="mt-1.5 text-2xs leading-relaxed text-fg-subtle">
            上传配音文件后，模型会按音频内容驱动原视频人物口型。
          </p>
          <div className="mt-3">
            <InputAudioPicker
              selectedAssetId={audioAssetId}
              onChange={setAudioAssetId}
            />
          </div>
          <p className="mt-2 text-2xs leading-relaxed text-fg-subtle">
            上传配音文件，≤100MB；口型内容和音色以音频为准。
          </p>
        </section>
      )}

      {/* Params section */}
      {selectedModel && Object.keys(selectedModel.supported_params).length > 0 && (
        <section>
          <SectionLabel index={idxParams} label="参数 · params" />
          <div className="mt-3 flex flex-col gap-4">
            <VideoParamChips
              model={selectedModel}
              value={videoParamsValue}
              onChange={setVideoParamsValue}
              variant="page"
            />
          </div>
        </section>
      )}

      {selectedModel && (
        <VideoMultiShot
          model={selectedModel}
          value={videoParamsValue}
          onChange={setVideoParamsValue}
          variant="page"
          sectionIndex={idxMultiShot}
        />
      )}

      {supportsRefMediaUrls && (
        <ReferenceMediaSection
          modelId={selectedModel?.model_id}
          show={showRefMedia}
          setShow={setShowRefMedia}
          videoAssetId={videoAssetId}
          onVideoChange={setVideoAssetId}
          audioAssetId={audioAssetId}
          onAudioChange={setAudioAssetId}
          sectionIndex={idxRefMedia}
        />
      )}

      <GenerationCtaBar inFlight={inFlight}>
        {referenceMediaError && (
          <p
            role="status"
            className="mb-3 inline-flex items-start gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-2 text-2xs leading-relaxed text-warning"
          >
            <AlertTriangle size={12} strokeWidth={2} className="mt-0.5 shrink-0" />
            <span>{referenceMediaError}</span>
          </p>
        )}
        <Button
          type="submit"
          variant="forge"
          size="lg"
          className="w-full justify-center"
          loading={mutation.isPending || isGenerating}
          disabled={
            !modelId ||
            (!multiShotEnabled && !isLipSyncAudioMode && !prompt.trim()) ||
            (isLipSyncVoiceRequired && !hasLipSyncVoice) ||
            promptOverLimit ||
            negativePromptOverLimit(selectedModel, negativePrompt) ||
            Boolean(inputAssetPairError) ||
            Boolean(referenceMediaError) ||
            Boolean(referenceVideoCheckError) ||
            mutation.isPending ||
            isGenerating ||
            capacityReached
          }
          iconLeft={
            // 火焰是「可以开锻」的邀请：排队 / 锻造中走 loading 三点脉冲，满负荷则一律不举火焰。
            !(mutation.isPending || isGenerating || capacityReached) ? (
              <Flame size={16} strokeWidth={1.75} />
            ) : undefined
          }
        >
          {mutation.isPending
            ? "排队中…"
            : isGenerating
              ? "锻造中…"
              : capacityReached
                ? "工坊满负荷 · 等一炉出来"
                : "开始锻造"}
        </Button>
      </GenerationCtaBar>
    </form>
  );
}
