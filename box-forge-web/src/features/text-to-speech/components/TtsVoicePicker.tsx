import { memo, useEffect, useMemo, useState } from "react";
import type { MouseEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, ChevronDown, Loader2, Pause, Play } from "lucide-react";
import type { TtsVoice } from "../../../lib/types";
import { Badge, ForgeDialogCloseButton, ToggleGroup } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { useVoicePreview } from "../hooks/useVoicePreview";

interface Props {
  modelId: string;
  voices: TtsVoice[];
  value: string;
  onChange: (voiceId: string) => void;
  disabled?: boolean;
  /** compact = 画布浮层：触发器 36px。 */
  variant?: "page" | "compact";
}

const TRIGGER_PAGE =
  "inline-flex min-h-12 w-full items-center justify-between gap-2 rounded-md border border-border bg-surface-2/70 py-1.5 pl-3 pr-2.5 text-sm text-fg outline-none transition-colors duration-instant hover:border-border-strong/70 hover:bg-surface-2 focus-visible:border-ember-500/60 focus-visible:ring-2 focus-visible:ring-ember-500/30 disabled:cursor-not-allowed disabled:opacity-50";
const TRIGGER_COMPACT = TRIGGER_PAGE.replace("min-h-12", "min-h-9").replace("py-1.5", "py-1");

const LANGUAGE_LABELS: Record<string, string> = {
  zh: "中文",
  en: "英语",
  ja: "日语",
  ko: "韩语",
  yue: "粤语",
  es: "西班牙语",
  pt: "葡萄牙语",
  fr: "法语",
  de: "德语",
  ru: "俄语",
  it: "意大利语",
  ar: "阿拉伯语",
  id: "印尼语",
  vi: "越南语",
  th: "泰语",
  hi: "印地语",
  tr: "土耳其语",
  nl: "荷兰语",
  pl: "波兰语",
};

// zh-* 方言：后缀 → 中文方言名（不在表里的 zh-* 原样显示，未知语种同理）。
const ZH_DIALECT_SUFFIX_LABELS: Record<string, string> = {
  Shanghai: "上海话",
  Beijing: "北京话",
  Nanjing: "南京话",
  Shaanxi: "陕西话",
  Minnan: "闽南话",
  Tianjin: "天津话",
  Sichuan: "四川话",
};

const GENDER_LABELS: Record<string, string> = {
  female: "女声",
  male: "男声",
  child: "童声",
  neutral: "中性",
  other: "其他",
};

function languageLabel(lang: string): string {
  if (lang.startsWith("zh-")) {
    return ZH_DIALECT_SUFFIX_LABELS[lang.slice(3)] ?? lang;
  }
  return LANGUAGE_LABELS[lang] ?? lang;
}

function genderLabel(gender: string): string {
  return GENDER_LABELS[gender] ?? gender;
}

/** 聚合出现过的取值，保留首次出现顺序（与 languages/genders 遍历顺序一致，稳定可测）。 */
function collectDistinct(voices: TtsVoice[], pick: (v: TtsVoice) => string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const voice of voices) {
    for (const value of pick(voice)) {
      if (!seen.has(value)) {
        seen.add(value);
        out.push(value);
      }
    }
  }
  return out;
}

/**
 * TTS 音色选择器：语种 tab + 性别筛选 + 行内试听。视觉/交互骨架对照
 * `digital-human/components/VoicePicker.tsx`，但音色数据来自 props（后端
 * `model.tts.voices`），非本地静态文件。试听走 `useVoicePreview`（全局缓存端点）。
 */
export const TtsVoicePicker = memo(function TtsVoicePicker({
  modelId,
  voices,
  value,
  onChange,
  disabled,
  variant = "page",
}: Props) {
  const [open, setOpen] = useState(false);
  const [activeLanguage, setActiveLanguage] = useState("all");
  const [activeGender, setActiveGender] = useState("all");
  const preview = useVoicePreview(modelId);
  const { prefetch } = preview;

  const selected = voices.find((v) => v.voice_id === value) ?? null;

  const languages = useMemo(() => collectDistinct(voices, (v) => v.languages), [voices]);
  const genders = useMemo(() => collectDistinct(voices, (v) => [v.gender]), [voices]);

  const languageOptions = useMemo(
    () => [
      { value: "all", label: "全部" },
      ...languages.map((lang) => ({ value: lang, label: languageLabel(lang) })),
    ],
    [languages],
  );
  const genderOptions = useMemo(
    () => [
      { value: "all", label: "全部" },
      ...genders.map((g) => ({ value: g, label: genderLabel(g) })),
    ],
    [genders],
  );

  const filtered = useMemo(() => {
    return voices.filter((v) => {
      if (activeLanguage !== "all" && !v.languages.includes(activeLanguage)) return false;
      if (activeGender !== "all" && v.gender !== activeGender) return false;
      return true;
    });
  }, [voices, activeLanguage, activeGender]);

  const prefetchVoiceIds = useMemo(
    () => filtered.slice(0, 6).map((voice) => voice.voice_id),
    [filtered],
  );

  useEffect(() => {
    if (!open) preview.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 切模型 → 音色宇宙变了，过滤/搜索必须回到「全部」。否则残留的语种/性别过滤
  // 会把新模型音色全部隐藏，且单语种模型（如 IndexTTS）连语种 tab 都不渲染
  // （<=2 项），用户无从清除 → 音色列表空掉的死状态。
  useEffect(() => {
    setActiveLanguage("all");
    setActiveGender("all");
  }, [modelId]);

  useEffect(() => {
    if (!open) return;
    prefetch(prefetchVoiceIds);
  }, [open, prefetch, prefetchVoiceIds]);

  function prefetchInitialVoices() {
    prefetch(selected ? [selected.voice_id, ...prefetchVoiceIds] : prefetchVoiceIds);
  }

  function handleSelect(voice: TtsVoice) {
    preview.stop();
    onChange(voice.voice_id);
    setOpen(false);
  }

  function handlePreviewClick(e: MouseEvent, voice: TtsVoice) {
    e.stopPropagation();
    if (preview.playingVoiceId === voice.voice_id) {
      preview.stop();
    } else {
      preview.play(voice.voice_id);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          aria-label="选择音色"
          aria-invalid={!value ? true : undefined}
          disabled={disabled}
          onMouseEnter={prefetchInitialVoices}
          onFocus={prefetchInitialVoices}
          className={variant === "compact" ? TRIGGER_COMPACT : TRIGGER_PAGE}
        >
          <span className="flex min-w-0 flex-1 items-center gap-2 text-left">
            {selected ? (
              <>
                <span className="block min-w-0 flex-1 truncate">{selected.name}</span>
                <Badge variant="spark" className="shrink-0">
                  {genderLabel(selected.gender)} · {languageLabel(selected.languages[0] ?? "")}
                </Badge>
              </>
            ) : (
              <span className="text-fg-muted">选择音色</span>
            )}
          </span>
          <ChevronDown size={15} strokeWidth={1.75} className="shrink-0 text-fg-muted" />
        </button>
      </Dialog.Trigger>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[82vh] w-[calc(100vw-28px)] max-w-[720px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-elev-3 outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95"
        >
          <div className="flex items-center justify-between border-b border-border bg-surface px-5 py-4">
            <div className="min-w-0">
              <Dialog.Title className="font-display text-base font-bold tracking-tight text-fg">
                选择音色
              </Dialog.Title>
              <p className="mt-0.5 text-2xs text-fg-subtle">
                {filtered.length} / {voices.length} 个音色
              </p>
            </div>
            <Dialog.Close asChild>
              <ForgeDialogCloseButton />
            </Dialog.Close>
          </div>

          <div className="space-y-2 border-b border-border bg-surface/95 px-5 py-3">
            {languageOptions.length > 2 && (
              <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-2">
                <span className="inline-flex h-7 items-center text-2xs font-medium text-fg-subtle">
                  语种
                </span>
                <ToggleGroup
                  variant="filter"
                  value={activeLanguage}
                  onValueChange={setActiveLanguage}
                  options={languageOptions}
                  ariaLabel="按语种筛选"
                />
              </div>
            )}
            {genderOptions.length > 2 && (
              <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-2">
                <span className="inline-flex h-7 items-center text-2xs font-medium text-fg-subtle">
                  声线
                </span>
                <ToggleGroup
                  variant="filter"
                  value={activeGender}
                  onValueChange={setActiveGender}
                  options={genderOptions}
                  ariaLabel="按性别筛选"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(236px,1fr))] gap-2.5 overflow-y-auto bg-bg/35 p-4">
            {filtered.length === 0 ? (
              <p className="col-span-full py-8 text-center text-sm text-fg-subtle">
                没有匹配的音色
              </p>
            ) : (
              filtered.map((v) => {
                const isSel = v.voice_id === value;
                const isPlaying = preview.playingVoiceId === v.voice_id;
                const isLoading = preview.loadingVoiceId === v.voice_id;
                return (
                  <div
                    key={v.voice_id}
                    onMouseEnter={() => prefetch([v.voice_id])}
                    onFocus={() => prefetch([v.voice_id])}
                    className={cx(
                      "relative h-[106px] cursor-pointer rounded-lg border p-3 pr-11 transition-[background-color,border-color,box-shadow]",
                      isSel
                        ? "border-ember-500/60 bg-ember-500/[0.08] shadow-[0_8px_26px_-22px_rgb(var(--ember-500-rgb)/0.75)]"
                        : "border-border bg-surface hover:border-border-strong hover:bg-surface-2/80",
                    )}
                  >
                    <button
                      type="button"
                      aria-label={`选择 ${v.name}`}
                      onClick={() => handleSelect(v)}
                      className="absolute inset-0 z-0 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ember-500/35 focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                    />
                    <div className="pointer-events-none relative z-10 grid h-full min-w-0 grid-rows-[auto_1fr_auto]">
                      <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold leading-5 text-fg">
                        <span className="truncate">{v.name}</span>
                        {isSel && (
                          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-ember-500 text-fg-on-ember">
                            <Check size={10} strokeWidth={2.75} />
                          </span>
                        )}
                      </span>
                      {v.description && (
                        <span className="mt-1 line-clamp-2 min-h-0 text-xs leading-[1.35] text-fg-subtle">
                          {v.description}
                        </span>
                      )}
                      {!v.description && <span aria-hidden="true" />}
                      <span className="flex min-w-0 flex-nowrap items-end gap-1 overflow-hidden">
                        <Badge variant="spark" className="shrink-0 px-2 py-0 text-2xs">
                          {genderLabel(v.gender)}
                        </Badge>
                        {v.languages.map((lang) => (
                          <Badge
                            key={lang}
                            variant="neutral"
                            className="max-w-[5.5rem] shrink truncate px-2 py-0 text-2xs"
                          >
                            {languageLabel(lang)}
                          </Badge>
                        ))}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label={`试听 ${v.name}`}
                      onClick={(e) => handlePreviewClick(e, v)}
                      className="absolute right-2.5 top-2.5 z-20 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-3/80 text-fg-muted shadow-[0_1px_0_rgba(255,255,255,0.45)_inset] transition-colors hover:bg-surface-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
                    >
                      {isLoading ? (
                        <Loader2 size={13} strokeWidth={2} className="animate-spin" />
                      ) : isPlaying ? (
                        <Pause size={13} strokeWidth={2} className="text-ember-text" />
                      ) : (
                        <Play size={13} strokeWidth={2} />
                      )}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {preview.error && (
            <div role="status" className="border-t border-border px-5 py-2 text-2xs text-error">
              {preview.error}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
});
