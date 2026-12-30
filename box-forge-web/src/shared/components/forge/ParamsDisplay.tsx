import { Check, Copy, Sparkles } from "lucide-react";
import { useState } from "react";
import { getKlingVoiceName } from "../../../data/klingVoices";
import {
  getOptionLabel,
  getParamHint,
  getParamLabel,
} from "../../../data/paramLabels";
import type { GenerationKind } from "../../../lib/types";
import { ExpandableText } from "./ExpandableText";

interface Props {
  /** 历史 generation 的 raw params dict (jsonb)。null/空对象 → 不渲染 section。 */
  params: Record<string, unknown> | null | undefined;
  /** 高亮 seed 一行：复现关键字段，配复制按钮。 */
  highlightSeed?: boolean;
  /** 生成类型语境。用于把跨媒体通用参数翻成正确量词。 */
  kind?: GenerationKind;
}

const HIDDEN_KEYS = new Set([
  // 隐藏「派生 / 内部」字段。用户角度看不出意义 / 会让 chip 列噪声。
  "video_list",
  "video_asset_id",
  "multi_prompt",
  "shot_type",
  "multi_shot",
  // negative_prompt / reference_*_url 走整段单行,不混在 chip 里
  "reference_video_url",
  "reference_audio_url",
]);

const LONG_TEXT_KEYS = new Set(["negative_prompt", "tts_text"]);

/** 把 seed 拎出来单独高亮;其它走 chip。 */
function partition(params: Record<string, unknown>): {
  seed: string | number | null;
  longTexts: Array<[string, string]>;
  others: Array<[string, string | number | boolean]>;
} {
  let seed: string | number | null = null;
  const longTexts: Array<[string, string]> = [];
  const others: Array<[string, string | number | boolean]> = [];
  for (const [k, v] of Object.entries(params)) {
    if (HIDDEN_KEYS.has(k)) continue;
    if (k === "seed") {
      if (typeof v === "number" || typeof v === "string") seed = v as string | number;
      continue;
    }
    if (LONG_TEXT_KEYS.has(k) && typeof v === "string") {
      if (v.trim()) longTexts.push([k, v]);
      continue;
    }
    if (
      typeof v === "string" ||
      typeof v === "number" ||
      typeof v === "boolean"
    ) {
      others.push([k, v]);
    }
  }
  return { seed, longTexts, others };
}

function displayLabelForParam(rawKey: string, kind: GenerationKind | undefined): string {
  if (rawKey === "n") {
    if (kind === "text_to_speech" || kind === "text_generation") return "段数";
    if (
      kind === "text_to_video" ||
      kind === "image_to_video" ||
      kind === "digital_human"
    ) {
      return "条数";
    }
  }
  return getParamLabel(rawKey);
}

export function ParamsDisplay({ params, highlightSeed = true, kind }: Props) {
  const [seedCopied, setSeedCopied] = useState(false);
  if (!params || Object.keys(params).length === 0) return null;

  const { seed, longTexts, others } = partition(params);
  const displayOthers: Array<[string, string | number | boolean]> =
    seed !== null && !highlightSeed ? [["seed", seed], ...others] : others;
  if (seed === null && longTexts.length === 0 && displayOthers.length === 0) return null;

  const voiceLanguage =
    params.voice_language === "zh" || params.voice_language === "en"
      ? params.voice_language
      : undefined;

  async function copySeed(value: string | number) {
    try {
      await navigator.clipboard.writeText(String(value));
      setSeedCopied(true);
      window.setTimeout(() => setSeedCopied(false), 1500);
    } catch {
      // clipboard rejected (insecure context) — silently noop
    }
  }

  return (
    <section data-testid="params-display" className="space-y-2">
      <p className="text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
        生成参数
      </p>
      {seed !== null && highlightSeed && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-ember-500/30 bg-ember-500/10 px-3 py-2">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-2xs font-medium text-ember-text">
              <Sparkles size={11} strokeWidth={1.85} />
              随机种子 · seed
            </p>
            <p className="mt-0.5 truncate font-mono text-sm text-fg">{seed}</p>
            <p className="mt-0.5 text-2xs text-fg-subtle">
              「再次生成」会自动带回；想换一张就清空 seed
            </p>
          </div>
          <button
            type="button"
            onClick={() => copySeed(seed)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-surface-2/70 px-2.5 py-1 text-xs text-fg-muted transition-colors duration-instant hover:bg-surface-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
          >
            {seedCopied ? (
              <>
                <Check size={12} strokeWidth={2} className="text-success" />
                已复制
              </>
            ) : (
              <>
                <Copy size={12} strokeWidth={1.75} />
                复制
              </>
            )}
          </button>
        </div>
      )}
      {longTexts.length > 0 && (
        <div className="space-y-1.5">
          {longTexts.map(([k, v]) => {
            const label = displayLabelForParam(k, kind);
            const hint = getParamHint(k);
            return (
              <div
                key={k}
                className="rounded-md bg-surface-2/40 px-3 py-2"
                title={hint}
              >
                <p className="text-2xs text-fg-subtle">{label}</p>
                <ExpandableText
                  text={v}
                  collapsedLines={2}
                  expandThreshold={64}
                  expandedMaxHeightClass="max-h-32"
                  expandLabel={`展开${label}`}
                  collapseLabel={`收起${label}`}
                  textClassName="mt-1 text-xs leading-relaxed text-fg"
                />
              </div>
            );
          })}
        </div>
      )}
      {displayOthers.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {displayOthers.map(([k, v]) => {
            const label = displayLabelForParam(k, kind);
            const valueLabel =
              k === "voice_id"
                ? getKlingVoiceName(String(v), voiceLanguage) ?? String(v)
                : getOptionLabel(k, v);
            const hint = getParamHint(k);
            return (
              <li
                key={k}
                className="flex max-w-full items-center gap-1.5 rounded-md bg-surface-2/60 px-2 py-1 text-2xs text-fg"
                title={hint}
              >
                <span className="shrink-0 text-fg-subtle">{label}</span>
                <span className="min-w-0 truncate font-medium">{valueLabel}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
