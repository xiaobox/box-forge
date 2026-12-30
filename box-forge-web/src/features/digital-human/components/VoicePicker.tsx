import { memo, useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, ChevronDown, Pause, Play, UserRound } from "lucide-react";
import {
  KLING_VOICES,
  VOICE_CATEGORIES,
  type KlingVoice,
  type VoiceCategory,
} from "../../../data/klingVoices";
import { ForgeDialogCloseButton } from "../../../shared/components/forge";
import { hasVoiceMedia } from "./voiceMedia";

interface Props {
  value: string;
  onChange: (voiceId: string) => void;
  language: "zh" | "en";
}

function voiceAssetKey(voice: Pick<KlingVoice, "assetKey" | "id">): string {
  return voice.assetKey ?? voice.id;
}

function voiceSamplePath(voice: KlingVoice): string {
  return `/voice/${voiceAssetKey(voice)}.${voice.sampleExt ?? "mp3"}`;
}

/** 头像：缺失/加载失败时退化为 category 占位 icon。 */
function VoiceAvatar({ assetKey, size }: { assetKey: string; size: number }) {
  const [errored, setErrored] = useState(false);
  const src = "/voice/" + assetKey + ".webp";
  if (errored || !hasVoiceMedia(src)) {
    return (
      <span
        data-testid="voice-avatar-fallback"
        className="flex shrink-0 items-center justify-center rounded-full bg-surface-3 text-fg-subtle"
        style={{ width: size, height: size }}
      >
        <UserRound size={size * 0.55} strokeWidth={1.75} />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      role="img"
      width={size}
      height={size}
      onError={() => setErrored(true)}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  );
}

export const VoicePicker = memo(function VoicePicker({ value, onChange, language }: Props) {
  const [open, setOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<VoiceCategory | "all">("all");
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [unavailableAssetKeys, setUnavailableAssetKeys] = useState<Record<string, true>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const voices = useMemo(
    () => KLING_VOICES.filter((v) => v.language === language),
    [language],
  );
  const selected = voices.find((v) => v.id === value) ?? null;

  // 该语种下实际出现的分类（空分类隐藏）；英文不分类。
  const categories = useMemo(() => {
    if (language === "en") return [] as VoiceCategory[];
    const present = new Set(voices.map((v) => v.category));
    return VOICE_CATEGORIES.filter((c) => present.has(c));
  }, [voices, language]);

  const shown = useMemo(() => {
    if (language === "en" || activeCategory === "all") return voices;
    return voices.filter((v) => v.category === activeCategory);
  }, [voices, activeCategory, language]);

  function stopPreview() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingKey(null);
  }

  function togglePreview(voice: KlingVoice) {
    const assetKey = voiceAssetKey(voice);
    if (playingKey === assetKey) {
      stopPreview();
      return;
    }
    stopPreview();
    const audio = new Audio(voiceSamplePath(voice));
    audio.onended = () => setPlayingKey(null);
    // 没有试听样本的音色：加载失败时静默复位并隐藏该卡的试听键，不让 ▶ 卡住
    audio.onerror = () => {
      if (audioRef.current === audio) setPlayingKey(null);
      setUnavailableAssetKeys((m) => ({ ...m, [assetKey]: true }));
    };
    audioRef.current = audio;
    void audio.play();
    setPlayingKey(assetKey);
  }

  function handleSelect(voice: KlingVoice) {
    stopPreview();
    onChange(voice.id);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) stopPreview();
  }, [open]);
  useEffect(() => {
    setActiveCategory("all");
    stopPreview();
  }, [language]);
  useEffect(() => () => stopPreview(), []);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          aria-label="选择音色"
          aria-invalid={!value ? true : undefined}
          className="inline-flex min-h-12 w-full items-center justify-between gap-2 rounded-md border border-border bg-surface-2/70 py-1.5 pl-3 pr-2.5 text-sm text-fg outline-none transition-colors duration-instant hover:border-border-strong/70 hover:bg-surface-2 focus-visible:border-ember-500/60 focus-visible:ring-2 focus-visible:ring-ember-500/30"
        >
          <span className="flex min-w-0 flex-1 items-center gap-2 text-left">
            {selected ? (
              <>
                <VoiceAvatar assetKey={voiceAssetKey(selected)} size={24} />
                <span className="block min-w-0 flex-1 truncate">
                  {selected.name}
                </span>
              </>
            ) : (
              <span className="text-fg-muted">请选择音色</span>
            )}
          </span>
          <ChevronDown size={15} strokeWidth={1.75} className="shrink-0 text-fg-muted" />
        </button>
      </Dialog.Trigger>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[80vh] w-[calc(100vw-32px)] max-w-[560px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-elev-3 outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95"
        >
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <Dialog.Title className="font-display text-base font-bold tracking-tight text-fg">
              选择音色
            </Dialog.Title>
            <Dialog.Close asChild>
              <ForgeDialogCloseButton />
            </Dialog.Close>
          </div>

          {categories.length > 0 && (
            <div
              role="group"
              aria-label="音色分类"
              className="flex flex-wrap items-center gap-1.5 border-b border-border px-5 py-3"
            >
              {(["all", ...categories] as const).map((c) => {
                const active = activeCategory === c;
                return (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveCategory(c)}
                    className={
                      "rounded-full px-3 py-1 text-xs font-medium tracking-[-0.005em] transition-[background-color,color,box-shadow] duration-short " +
                      (active
                        ? "bg-ember-500 text-fg-on-ember shadow-[0_4px_14px_-6px_rgb(var(--ember-500-rgb)/0.55),0_0_0_1px_rgb(var(--ember-500-rgb)/0.35)]"
                        : "text-fg-muted hover:bg-surface-3/60 hover:text-fg")
                    }
                  >
                    {c === "all" ? "全部" : c}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 overflow-y-auto p-4 sm:grid-cols-4">
            {shown.map((v: KlingVoice) => {
              const assetKey = voiceAssetKey(v);
              const isSel = v.id === value;
              const isPlaying = playingKey === assetKey;
              return (
                <div
                  key={`${v.language}-${v.id}`}
                  className={
                    "group/voice relative flex flex-col items-center gap-1.5 rounded-lg border p-3 text-center transition-colors " +
                    (isSel
                      ? "border-ember-500/60 bg-ember-500/[0.07]"
                      : "border-border bg-surface-2/50 hover:border-border-strong hover:bg-surface-2")
                  }
                >
                  <button
                    type="button"
                    aria-label={`选择 ${v.name}`}
                    onClick={() => handleSelect(v)}
                    className="flex w-full flex-col items-center gap-1.5 outline-none"
                  >
                    <VoiceAvatar assetKey={assetKey} size={48} />
                    <span className="flex max-w-full items-center gap-1 text-xs font-medium text-fg">
                      {v.name}
                      {isSel && <Check size={12} strokeWidth={2.5} className="text-ember-text" />}
                    </span>
                    {v.description && (
                      <span className="line-clamp-2 text-[10px] leading-tight text-fg-subtle">
                        {v.description}
                      </span>
                    )}
                  </button>
                  {hasVoiceMedia(voiceSamplePath(v)) && !unavailableAssetKeys[assetKey] && (
                    <button
                      type="button"
                      aria-label={`试听 ${v.name}`}
                      onClick={() => togglePreview(v)}
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-3/80 text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
                    >
                      {isPlaying ? (
                        <Pause size={13} strokeWidth={2} className="text-ember-text" />
                      ) : (
                        <Play size={13} strokeWidth={2} />
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
});
