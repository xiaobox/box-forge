import { imageParamsError } from "../../../shared/generation-params/lib/imagePolicy";
import { useEffect, useRef } from "react";
import { Flame, KeyboardIcon } from "lucide-react";
import { type Generation } from "../../../lib/types";
import { countUnicodeCodePoints } from "../../../lib/textLength";
import {
  Button,
  ModelInfoCard,
  ModelSelector,
  RefFilterToggle,
  SectionLabel,
  Tag,
  Textarea,
} from "../../../shared/components/forge";
import { InputAssetPicker } from "../../image-to-video/components/InputAssetPicker";
import { MultiAssetPicker } from "../../image-to-video/components/MultiAssetPicker";
import { useGlobalImagePaste } from "../../../shared/hooks/useGlobalImagePaste";
import { useT2IForm } from "../hooks/useT2IForm";
import { ImageParams } from "../../../shared/generation-params/image/ImageParams";
import { ReuseAdjustments } from "../../reuse-generation/components/ReuseAdjustments";
import { useReuseCommandFromUrl } from "../../reuse-generation/useReuseCommandFromUrl";
import { PromptLibraryToolbar } from "../../prompt-library/components/PromptLibraryToolbar";
import { ProjectContextPicker, useProjectContext } from "../../shared/project-context";
import { GenerationCtaBar } from "../../../shared/generations/GenerationCtaBar";

interface Props {
  onCreated: (g: Generation) => void;
  initialPrompt?: string;
  /** 当前是否有正在跑的 generation。worker 异步出图期间按钮要 disable，
   * 只看 mutation.isPending 不够（POST /generations 几百毫秒就完成了）。 */
  isGenerating?: boolean;
  /** 进入页面时已携带的 generation id (e.g. /t2i?g=xxx，从「后台任务」「查看」跳来)。
   *  没显式 ?reuse= 时,fall back 用这个 id 触发同款 reconcile 回填,让 prompt /
   *  模型 / params / 参考图全部带回；这个 URL 由右侧 canvas polling 占着,
   *  不能被表单清掉,所以 capture 后保持原样。 */
  restoreFromGenerationId?: string;
  /** 在途任务已达并发上限（spec 2026-08-27-generation-feed §4）：CTA 锁定并提示「工坊满负荷」。 */
  capacityReached?: boolean;
  /** 当前在途数 / 上限；count > 0 时在 CTA 下方渲染「N / M 炉在途」+ RunningHint。 */
  inFlight?: { count: number; limit: number };
  /** 每次变化聚焦主提示词框（炉台空炉位点击时由页面 +1）。 */
  focusPromptRequestKey?: number;
}


export function PromptForm({
  onCreated,
  initialPrompt = "",
  isGenerating = false,
  restoreFromGenerationId,
  capacityReached = false,
  inFlight,
  focusPromptRequestKey,
}: Props) {
  const reuseCommand = useReuseCommandFromUrl(restoreFromGenerationId);
  const { selectedProjectId, setSelectedProjectId } = useProjectContext();
  const promptRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!focusPromptRequestKey) return;
    promptRef.current?.focus();
  }, [focusPromptRequestKey]);

  const {
    referenceImageChecks,
    prompt,
    setPrompt,
    modelId,
    setModelId,
    error,
    inputAssetIds,
    selectedModel,
    compatibleModels,
    slots,
    slotRanges,
    refOnlyFilter,
    showSlotPickers,
    mutation,
    handleSubmit,
    handleKeyDown,
    setAssetAt,
    setSliceAt,
    toggleRefFilter,
    pasteImages,
    reuseAdjustments,
    dismissAdjustments,
    imageParamsValue,
    setImageParamsValue,
  } = useT2IForm({
    onCreated,
    initialPrompt,
    isGenerating: isGenerating || capacityReached,
    reuseFromGenerationId: reuseCommand.id,
    reuseRequestKey: reuseCommand.key,
    selectedProjectId,
  });

  useGlobalImagePaste(pasteImages, showSlotPickers);

  const promptMax = selectedModel?.prompt_max_length ?? 0;
  const promptLength = countUnicodeCodePoints(prompt.trim());
  const promptWarn = Math.max(promptMax - 400, Math.floor(promptMax * 0.9));

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-7">
      <ReuseAdjustments
        adjustments={reuseAdjustments}
        onDismiss={dismissAdjustments}
      />
      {error && <Tag variant="error">{error}</Tag>}
      <ProjectContextPicker value={selectedProjectId} onChange={setSelectedProjectId} />

      {/* Prompt section */}
      <section>
        <div className="flex items-center justify-between gap-3">
          <SectionLabel index="01" label="提示词 · prompt" />
          <PromptLibraryToolbar
            promptDraft={prompt}
            onApply={setPrompt}
            projectId={selectedProjectId}
          />
        </div>
        <div className="mt-3 relative">
          <Textarea
            ref={promptRef}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              showSlotPickers
                ? "描述要怎么改这张图 — 风格、添加元素、局部替换…"
                : "描述你想生成的画面 —— 风格、主体、氛围、镜头…"
            }
            rows={5}
            required={!selectedModel?.allows_image_only || !inputAssetIds.some(Boolean)}
            style={{ minHeight: 140 }}
            aria-invalid={promptLength > promptMax || undefined}
            className={
              promptLength > promptMax
                ? "border-error focus:border-error focus:ring-error/20"
                : ""
            }
          />
          <div
            className={
              "pointer-events-none absolute bottom-2 right-3 select-none text-[10px] tabular " +
              (promptLength > promptMax
                ? "text-error"
                : promptLength >= promptWarn
                  ? "text-warning"
                  : "text-fg-subtle/80")
            }
          >
            {promptLength}/{promptMax}
            {promptLength > promptMax
              ? `（已超 ${promptLength - promptMax} 字，请删减后再提交）`
              : ""}
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1 text-2xs text-fg-subtle">
            <KeyboardIcon size={11} strokeWidth={1.75} />
            ⌘ Enter 也能提交
          </span>
          <RefFilterToggle
            active={refOnlyFilter}
            onToggle={toggleRefFilter}
            activeLabel="显示全部模型"
            inactiveLabel="只看支持参考图的模型"
            activeTitle="已筛选到支持参考图的模型，点击恢复全部"
            inactiveTitle="只看支持参考图 / 图编辑的模型"
          />
        </div>
      </section>

      {/* Model section — 永远在 prompt 下面，让用户先选模型 */}
      <section>
        <SectionLabel index="02" label="模型 · model" />
        <div className="mt-3">
          <ModelSelector
            models={compatibleModels}
            value={modelId}
            onChange={setModelId}
            kind="text_to_image"
          />
        </div>
        {selectedModel && <ModelInfoCard model={selectedModel} />}
      </section>

      {/* Reference images — 选了带 slot 的模型才出现 */}
      {showSlotPickers && (
        <section>
          <SectionLabel index="03" label="参考图 · reference image" />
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
          <div className="mt-3 flex flex-col gap-3">
            {slots.map((slot, i) => {
              const range = slotRanges[i];
              if (!range) return null;
              const max = Math.max(1, slot.max_count);
              if (max === 1) {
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
                  selectedAssetIds={inputAssetIds.slice(range.start, range.end)}
                  onChange={(next) => setSliceAt(range.start, range.end, next)}
                  slot={{
                    label: slot.label,
                    required: slot.required,
                    description: slot.description,
                    maxCount: max,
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
        </section>
      )}

      {/* Params section */}
      {selectedModel && Object.keys(selectedModel.supported_params).length > 0 && (
        <section>
          <SectionLabel
            index={showSlotPickers ? "04" : "03"}
            label="参数 · params"
          />
          <div className="mt-3 flex flex-col gap-4">
            <ImageParams
              model={selectedModel}
              value={imageParamsValue}
              onChange={setImageParamsValue}
              hasReferences={inputAssetIds.some(Boolean)}
              variant="page"
            />
          </div>
        </section>
      )}

      {selectedModel?.allows_image_only === true && <p className="text-xs text-fg-subtle">不填写提示词时，将按参考图生成并保留主体、构图和风格。</p>}

      {referenceImageChecks.error && <p role="status" className="text-xs text-error">{referenceImageChecks.error}{referenceImageChecks.canRetry && <button type="button" className="ml-2 text-ember-text" onClick={referenceImageChecks.retry}>重新检查</button>}</p>}
      {/* Submit */}
      <GenerationCtaBar inFlight={inFlight}>
        <Button
          type="submit"
          variant="forge"
          size="lg"
          className="w-full justify-center"
          loading={mutation.isPending || isGenerating}
          disabled={
            !!referenceImageChecks.error ||
            !!(selectedModel && imageParamsError(selectedModel, imageParamsValue.params, inputAssetIds.some(Boolean))) ||
            !modelId ||
            (!prompt.trim() && !(selectedModel?.allows_image_only === true && inputAssetIds.some(Boolean))) ||
            promptLength > promptMax ||
            mutation.isPending ||
            isGenerating ||
            capacityReached
          }
          iconLeft={
            // 火焰是「可以开锻」的邀请：点火 / 锻造中走 loading 三点脉冲，满负荷则一律不举火焰。
            !(mutation.isPending || isGenerating || capacityReached) ? (
              <Flame size={16} strokeWidth={1.75} />
            ) : undefined
          }
        >
          {mutation.isPending
            ? "点火中…"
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
