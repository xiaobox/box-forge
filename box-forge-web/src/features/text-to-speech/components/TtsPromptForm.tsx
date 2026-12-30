import { useState } from "react";
import * as Collapsible from "@radix-ui/react-collapsible";
import { ChevronDown, Flame, KeyboardIcon, SlidersHorizontal } from "lucide-react";
import type { Generation } from "../../../lib/types";
import { countUnicodeCodePoints } from "../../../lib/textLength";
import { Button, ModelSelector, SectionLabel, Tag } from "../../../shared/components/forge";
import { ttsHasAdvancedControls } from "../../../shared/generation-params/lib/ttsVoice";
import { VoiceAdvancedSection } from "../../../shared/generation-params/voice/VoiceAdvancedSection";
import { VoicePerformanceSection } from "../../../shared/generation-params/voice/VoicePerformanceSection";
import { VoiceSourceSection } from "../../../shared/generation-params/voice/VoiceSourceSection";
import { ReuseAdjustments } from "../../reuse-generation/components/ReuseAdjustments";
import { useReuseCommandFromUrl } from "../../reuse-generation/useReuseCommandFromUrl";
import { ProjectContextPicker, useProjectContext } from "../../shared/project-context";
import { GenerationCtaBar } from "../../../shared/generations/GenerationCtaBar";
import { useTtsForm } from "../hooks/useTtsForm";
import { TtsTextEditor } from "./TtsTextEditor";

interface Props {
  onCreated: (g: Generation) => void;
  isGenerating?: boolean;
  initialPrompt?: string;
  restoreFromGenerationId?: string;
  /** 在途任务已达并发上限（spec 2026-08-27-generation-feed §4）：CTA 锁定并提示「工坊满负荷」。 */
  capacityReached?: boolean;
  /** 当前在途数 / 上限；count > 0 时在 CTA 下方渲染「N / M 炉在途」+ RunningHint。 */
  inFlight?: { count: number; limit: number };
  /** 每次变化聚焦文本框（炉台空炉位点击时由页面 +1）。 */
  focusPromptRequestKey?: number;
}

export function TtsPromptForm({
  onCreated,
  isGenerating = false,
  initialPrompt = "",
  restoreFromGenerationId,
  capacityReached = false,
  inFlight,
  focusPromptRequestKey,
}: Props) {
  const reuseCommand = useReuseCommandFromUrl(restoreFromGenerationId);
  const { selectedProjectId, setSelectedProjectId } = useProjectContext();
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const f = useTtsForm({
    onCreated,
    // 满负荷时按钮之外的提交路径（键盘 / 表单 submit）也要拦住，所以并进表单 hook 的提交锁。
    isGenerating: isGenerating || capacityReached,
    initialPrompt,
    reuseFromGenerationId: reuseCommand.id,
    reuseRequestKey: reuseCommand.key,
    selectedProjectId,
  });

  const tts = f.selectedTts;
  const selectedModel = f.selectedModel;

  const promptMax = selectedModel?.prompt_max_length ?? 0;
  const promptLength = countUnicodeCodePoints(f.prompt.trim());

  return (
    <form onSubmit={f.handleSubmit} className="flex flex-col gap-7">
      <ReuseAdjustments adjustments={f.reuseAdjustments} onDismiss={f.dismissAdjustments} />
      {f.error && <Tag variant="error">{f.error}</Tag>}
      <ProjectContextPicker value={selectedProjectId} onChange={setSelectedProjectId} />

      {/* 01 模型 */}
      <section>
        <SectionLabel index="01" label="模型 · model" />
        <div className="mt-3">
          <ModelSelector
            models={f.compatibleModels}
            value={f.modelId}
            onChange={f.setModelId}
            kind="text_to_speech"
          />
        </div>
      </section>

      {/* 02 文本 */}
      <section>
        <SectionLabel index="02" label="文本 · text" />
        <div className="mt-3">
          <TtsTextEditor
            value={f.prompt}
            onChange={f.setPrompt}
            maxLength={promptMax}
            supportsPause={tts?.supports_pause_markup ?? false}
            interjections={tts?.interjections ?? []}
            focusRequestKey={focusPromptRequestKey}
            onKeyDown={f.handleKeyDown}
          />
        </div>
        <div className="mt-2 flex items-center gap-1 text-2xs text-fg-subtle">
          <KeyboardIcon size={11} strokeWidth={1.75} />
          ⌘ Enter 也能提交
        </div>
      </section>

      {/* 03 音色 */}
      {tts && selectedModel && (
        <section>
          <SectionLabel index="03" label="音色 · voice" />
          <div className="mt-3 flex flex-col gap-3">
            <VoiceSourceSection
              model={selectedModel}
              tts={tts}
              value={f.voiceParamsValue}
              onChange={f.setVoiceParamsValue}
            />
          </div>
        </section>
      )}

      {/* 04 表现 */}
      {tts && (
        <section>
          <SectionLabel index="04" label="表现 · performance" />
          <div className="mt-3 flex flex-col gap-4">
            <VoicePerformanceSection tts={tts} value={f.voiceParamsValue} onChange={f.setVoiceParamsValue} />
          </div>
        </section>
      )}

      {/* 05 高级设置：作为一个独立卡片容器（边框圆角包裹整块，顶部 header bar + 分隔线 +
          内边距内容）。用「容器」而非「缩进/左轨」体现层级——所有进阶控件归属为一个单元。 */}
      {tts && ttsHasAdvancedControls(tts) && selectedModel && (
        <Collapsible.Root
          open={advancedOpen}
          onOpenChange={setAdvancedOpen}
          className="overflow-hidden rounded-xl border border-border/70 bg-surface-2/20"
        >
          <Collapsible.Trigger asChild>
            <button
              type="button"
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-fg transition-colors duration-instant hover:bg-surface-2/40"
            >
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal size={15} strokeWidth={1.75} className="text-fg-muted" />
                高级设置
              </span>
              <ChevronDown
                size={15}
                strokeWidth={1.75}
                className={`text-fg-muted transition-transform duration-short ${advancedOpen ? "rotate-180" : ""}`}
              />
            </button>
          </Collapsible.Trigger>
          <Collapsible.Content>
            <div className="flex flex-col gap-5 border-t border-border/60 px-4 py-4">
              <VoiceAdvancedSection
                model={selectedModel}
                tts={tts}
                value={f.voiceParamsValue}
                onChange={f.setVoiceParamsValue}
              />
            </div>
          </Collapsible.Content>
        </Collapsible.Root>
      )}

      {/* Submit */}
      <GenerationCtaBar inFlight={inFlight}>
        <Button
          type="submit"
          variant="forge"
          size="lg"
          className="w-full justify-center"
          loading={f.mutation.isPending || isGenerating}
          disabled={
            !f.modelId ||
            !f.prompt.trim() ||
            promptLength > promptMax ||
            f.mutation.isPending ||
            isGenerating ||
            capacityReached
          }
          iconLeft={
            // 火焰是「可以开锻」的邀请：点火 / 锻造中走 loading 三点脉冲，满负荷则一律不举火焰。
            !(f.mutation.isPending || isGenerating || capacityReached) ? (
              <Flame size={16} strokeWidth={1.75} />
            ) : undefined
          }
        >
          {f.mutation.isPending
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
