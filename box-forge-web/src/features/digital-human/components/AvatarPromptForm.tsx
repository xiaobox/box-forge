import { useEffect, useRef, type CSSProperties, type KeyboardEvent } from "react";
import { useAvatarForm } from "../hooks/useAvatarForm";
import { InputAssetPicker } from "../../image-to-video/components/InputAssetPicker";
import { InputAudioPicker } from "../../image-to-video/components/InputAudioPicker";
import { VoicePicker } from "./VoicePicker";
import { Alert, Button, SectionLabel, Textarea, ToggleGroup } from "../../../shared/components/forge";
import { ProjectContextPicker, useProjectContext } from "../../shared/project-context";
import { GenerationCtaBar } from "../../../shared/generations/GenerationCtaBar";
import {
  AVATAR_AUDIO_ACCEPT,
  AVATAR_AUDIO_INPUT_CONSTRAINTS,
  AVATAR_IMAGE_ACCEPT,
  AVATAR_IMAGE_INPUT_CONSTRAINTS,
  uploadAvatarAudioAsset,
  uploadAvatarImageAsset,
  type Generation,
} from "../api";
import {
  CheckCircle2,
  CircleDashed,
  Flame,
  Headphones,
  KeyboardIcon,
  Mic,
  Pause,
  Play,
  Upload,
} from "lucide-react";
import { countUnicodeCodePoints } from "../../../lib/textLength";

interface Props {
  onCreated: (g: Generation) => void;
  isGenerating?: boolean;
  /** External prompt override (from canvas example pick). */
  externalPrompt?: string;
  externalPromptKey?: number;
  reuseFromGenerationId?: string;
  reuseRequestKey?: number;
  /** 在途任务已达并发上限（spec 2026-08-27-generation-feed §4）：CTA 锁定并提示「工坊满负荷」。 */
  capacityReached?: boolean;
  /** 当前在途数 / 上限；count > 0 时在 CTA 下方渲染「N / M 炉在途」+ RunningHint。 */
  inFlight?: { count: number; limit: number };
  /** 每次变化聚焦表演提示框（炉台空炉位点击时由页面 +1）。 */
  focusPromptRequestKey?: number;
}

export function AvatarPromptForm({
  onCreated,
  isGenerating = false,
  externalPrompt,
  externalPromptKey,
  reuseFromGenerationId,
  reuseRequestKey,
  capacityReached = false,
  inFlight,
  focusPromptRequestKey,
}: Props) {
  const { selectedProjectId, setSelectedProjectId } = useProjectContext();
  const promptRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!focusPromptRequestKey) return;
    promptRef.current?.focus();
  }, [focusPromptRequestKey]);

  const f = useAvatarForm({
    onCreated,
    // 满负荷并入表单锁：键盘 / 表单 submit 两条不走按钮的提交路径也被 submit() 的守卫拦住。
    isGenerating: isGenerating || capacityReached,
    reuseFromGenerationId,
    reuseRequestKey,
    selectedProjectId,
  });

  useEffect(() => {
    if (!externalPrompt) return;
    f.setPrompt(externalPrompt);
  }, [externalPrompt, externalPromptKey, f.setPrompt]);

  const modeOptions = f.avatarModels.map((m) => ({
    value: m.model_id,
    label: m.display_name,
  }));

  const audioSourceOptions = [
    { value: "upload" as const, label: "上传音频", Icon: Upload },
    { value: "tts" as const, label: "文字转语音", Icon: Mic },
  ];

  const langOptions = [
    { value: "zh" as const, label: "中文" },
    { value: "en" as const, label: "英文" },
  ];
  const hasRequiredAudio =
    f.audioSource === "upload"
      ? Boolean(f.audioAssetId)
      : Boolean(f.ttsText.trim() && f.voiceId);
  const promptLength = countUnicodeCodePoints(f.prompt.trim());
  const ttsTextLength = countUnicodeCodePoints(f.ttsText.trim());
  const promptTooLong = promptLength > f.promptMax;
  const ttsTextTooLong = f.audioSource === "tts" && ttsTextLength > f.ttsTextMax;
  const canSubmit =
    Boolean(f.modelId && f.imageAssetId && hasRequiredAudio) &&
    !promptTooLong &&
    !ttsTextTooLong &&
    !f.submitting &&
    !f.modelsLoading;
  // f.submitting 已把 capacityReached 并进去；CTA 文案要先分「满负荷」再分「锻造中」，
  // 满负荷时既不走 loading 脉冲也不举火焰（与 t2i / t2v / tts 一致）。
  const busy = f.submitting && !capacityReached;

  function handlePromptKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      if (canSubmit) f.submit();
    }
  }
  const ttsPreviewButtonLabel = f.ttsPreview.isLocked
    ? f.ttsPreview.isPlaying
      ? "暂停"
      : "重新播放"
    : "试听这段文字";
  const ttsPreviewButtonIcon = f.ttsPreview.isLocked ? (
    f.ttsPreview.isPlaying ? (
      <Pause size={14} strokeWidth={1.75} />
    ) : (
      <Play size={14} strokeWidth={1.75} />
    )
  ) : (
    <Mic size={14} strokeWidth={1.75} />
  );
  const ttsPreviewStatusLabel = f.ttsPreview.isLocked
    ? "已锁定为成片声音"
    : f.ttsPreview.canPreview
      ? "已准备好试听"
      : f.ttsText.trim()
        ? "选择音色后可试听"
        : "输入文案后可试听";
  const ttsPreviewStatusClass = f.ttsPreview.isLocked
    ? "border-ember-500/45 bg-ember-500/15 text-ember-text shadow-[0_0_0_1px_rgb(var(--ember-500-rgb)/0.10),0_10px_24px_-18px_rgb(var(--ember-500-rgb)/0.9)]"
    : f.ttsPreview.canPreview
      ? "border-ember-500/40 bg-ember-500/12 text-ember-text shadow-[0_0_0_1px_rgb(var(--ember-500-rgb)/0.08)]"
      : "border-border-strong bg-surface-3/70 text-fg-muted";
  const TtsPreviewStatusIcon = f.ttsPreview.isLocked
    ? CheckCircle2
    : f.ttsPreview.canPreview
      ? Headphones
      : CircleDashed;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) f.submit();
      }}
      className="flex flex-col gap-5"
    >
      <ProjectContextPicker value={selectedProjectId} onChange={setSelectedProjectId} />
      {/* 01 · 模式 */}
      {modeOptions.length > 0 && (
        <div className="flex flex-col gap-3">
          <SectionLabel index="01" label="模式" />
          <ToggleGroup
            fullWidth
            value={f.modelId}
            onValueChange={f.setModelId}
            options={modeOptions}
            ariaLabel="生成模式"
          />
        </div>
      )}

      {/* 02 · 形象参考图 */}
      <div className="flex flex-col gap-3">
        <SectionLabel index="02" label="形象参考图" />
        <InputAssetPicker
          selectedAssetId={f.imageAssetId}
          onChange={f.setImageAssetId}
          uploadFn={uploadAvatarImageAsset}
          accept={AVATAR_IMAGE_ACCEPT}
          slot={{
            label: "形象参考图",
            required: true,
            description: "人物 / 角色图，建议选择清晰正脸或半身像。",
            ...AVATAR_IMAGE_INPUT_CONSTRAINTS,
          }}
        />
      </div>

      {/* 03 · 声音 */}
      <div className="flex flex-col gap-3">
        <SectionLabel index="03" label="声音" />
        <ToggleGroup
          fullWidth
          value={f.audioSource}
          onValueChange={f.setAudioSource}
          options={audioSourceOptions}
          ariaLabel="声音来源"
        />

        {f.audioSource === "upload" ? (
          <InputAudioPicker
            selectedAssetId={f.audioAssetId}
            onChange={f.setAudioAssetId}
            uploadFn={uploadAvatarAudioAsset}
            accept={AVATAR_AUDIO_ACCEPT}
            helpText="点击 / 拖拽上传音频（WAV / MP3 / M4A / AAC，≤5MB，2-300秒）"
            enableGeneratedAudioPick
            candidateConstraints={AVATAR_AUDIO_INPUT_CONSTRAINTS}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="rounded-lg border border-border bg-surface-2/35 p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]">
              <div className="mb-2 flex items-center justify-between gap-3 px-1">
                <span className="text-xs font-medium text-fg-muted">口播文案</span>
                <span
                  className={`text-2xs tabular-nums ${ttsTextTooLong ? "text-error" : "text-fg-subtle"}`}
                >
                  {ttsTextLength} / {f.ttsTextMax}
                </span>
              </div>
              <Textarea
                value={f.ttsText}
                onChange={(e) => f.setTtsText(e.target.value)}
                aria-invalid={ttsTextTooLong}
                placeholder="输入要让形象说出的文字…"
                rows={3}
                className="border-border bg-surface"
              />
              <div className="mt-2 flex flex-col gap-2 border-t border-border/70 px-1 pt-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-2">
                  <Button
                    type="button"
                    variant="anvil"
                    size="sm"
                    className={
                      f.ttsPreview.canPreview || f.ttsPreview.isLocked
                        ? "border-ember-500/30 bg-ember-500/10 text-ember-text hover:bg-ember-500/15"
                        : ""
                    }
                    loading={f.ttsPreview.status === "loading"}
                    disabled={!f.ttsPreview.canPreview}
                    onClick={
                      f.ttsPreview.isLocked ? f.ttsPreview.togglePlay : f.ttsPreview.preview
                    }
                    iconLeft={ttsPreviewButtonIcon}
                  >
                    {ttsPreviewButtonLabel}
                  </Button>
                </div>
                <span
                  className={
                    "inline-flex min-h-8 w-fit items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold " +
                    ttsPreviewStatusClass
                  }
                >
                  <TtsPreviewStatusIcon size={14} strokeWidth={2} />
                  {ttsPreviewStatusLabel}
                </span>
              </div>
              {f.ttsPreview.status === "error" && f.ttsPreview.error && (
                <span className="mt-1.5 block text-2xs text-error">
                  {f.ttsPreview.error}
                </span>
              )}
            </div>

            {/* 语种 segmented + 音色下拉 */}
            <div className="flex flex-col gap-2">
              <ToggleGroup
                fullWidth
                value={f.voiceLanguage}
                onValueChange={f.setVoiceLanguage}
                options={langOptions}
                ariaLabel="语种"
              />
              <VoicePicker
                value={f.voiceId}
                onChange={f.setVoiceId}
                language={f.voiceLanguage}
              />
            </div>

            <VoiceSpeedControl value={f.voiceSpeed} onChange={f.setVoiceSpeed} />
          </div>
        )}
      </div>

      {/* 04 · 角色表现 */}
      <div className="flex flex-col gap-3">
        <SectionLabel index="04" label="角色表现（选填 · 建议留空）" />
        <p className="text-2xs leading-relaxed text-fg-subtle">
          留空时成片更干净。填写动作 / 情绪描述时，画面偶尔会出现不需要的字幕；只有确实要指定具体表演时再填写。
        </p>
        <Textarea
          ref={promptRef}
          value={f.prompt}
          onChange={(e) => f.setPrompt(e.target.value)}
          onKeyDown={handlePromptKeyDown}
          aria-invalid={promptTooLong}
          placeholder="（可留空）如需指定表演：一边说话一边自信微笑，轻微点头"
          rows={2}
          style={{ minHeight: 60 }}
        />
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1 text-2xs text-fg-subtle">
            <KeyboardIcon size={11} strokeWidth={1.75} />
            ⌘ Enter 也能提交
          </span>
          <span
            className={`text-2xs tabular-nums ${promptTooLong ? "text-error" : "text-fg-subtle"}`}
          >
            {promptLength} / {f.promptMax}
          </span>
        </div>
      </div>

      {f.error && (
        <Alert variant="error" role="alert">
          {f.error}
        </Alert>
      )}

      <GenerationCtaBar inFlight={inFlight}>
        <Button
          type="submit"
          variant="forge"
          size="lg"
          className="w-full justify-center"
          loading={busy}
          disabled={!canSubmit || capacityReached}
          iconLeft={
            // 火焰是「可以开锻」的邀请：锻造中走 loading 三点脉冲，满负荷则一律不举火焰。
            !busy && !capacityReached ? <Flame size={16} strokeWidth={1.75} /> : undefined
          }
        >
          {capacityReached ? "工坊满负荷 · 等一炉出来" : busy ? "锻造中…" : "开始锻造"}
        </Button>
      </GenerationCtaBar>
    </form>
  );
}

const VOICE_SPEED_MIN = 0.8;
const VOICE_SPEED_MAX = 2.0;
const VOICE_SPEED_NORMAL = 1.0;

function VoiceSpeedControl({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const progress =
    ((value - VOICE_SPEED_MIN) / (VOICE_SPEED_MAX - VOICE_SPEED_MIN)) * 100;
  const normalProgress =
    ((VOICE_SPEED_NORMAL - VOICE_SPEED_MIN) / (VOICE_SPEED_MAX - VOICE_SPEED_MIN)) * 100;
  const clampedProgress = Math.min(100, Math.max(0, progress));

  return (
    <div className="rounded-lg border border-border bg-surface-2/50 px-3 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-fg-muted">语速</span>
        <output
          htmlFor="avatar-voice-speed"
          className="rounded-full border border-ember-500/25 bg-ember-500/10 px-2 py-0.5 text-2xs font-semibold tabular-nums text-ember-text"
        >
          {value.toFixed(1)}x
        </output>
      </div>
      <div className="mt-3">
        <input
          id="avatar-voice-speed"
          type="range"
          aria-label="语速"
          aria-valuetext={`${value.toFixed(1)} 倍速`}
          min={VOICE_SPEED_MIN}
          max={VOICE_SPEED_MAX}
          step={0.1}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="forge-range w-full"
          style={{ "--forge-range-fill": `${clampedProgress}%` } as CSSProperties}
        />
        <div className="relative mt-2 h-4 text-[10px] tabular-nums text-fg-subtle">
          <span className="absolute left-0 top-0">0.8x</span>
          <button
            type="button"
            onClick={() => onChange(VOICE_SPEED_NORMAL)}
            className="absolute top-0 -translate-x-1/2 rounded-full px-1 text-fg-muted transition-colors duration-instant hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
            style={{ left: `${normalProgress}%` }}
          >
            1.0x
          </button>
          <span className="absolute right-0 top-0">2.0x</span>
        </div>
      </div>
    </div>
  );
}
