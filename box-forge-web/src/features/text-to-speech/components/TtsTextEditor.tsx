import { useEffect, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { AlertTriangle, Smile, Timer } from "lucide-react";
import { Alert } from "../../../shared/components/forge/Alert";
import { Button } from "../../../shared/components/forge/Button";
import { Textarea } from "../../../shared/components/forge/Input";
import { cx } from "../../../shared/components/forge/utils";
import { buildPauseMarkup, findMarkups, insertMarkup, type MarkupHit } from "../lib/ttsMarkup";
import { countUnicodeCodePoints } from "../../../lib/textLength";

/** 语气词中文面板映射（doc 19 个固定词，同 `ttsMarkup.ts` 的 `INTERJECTION_WORDS`）。
 *  面板按 `interjections` prop 过滤——模型侧只声明支持的子集就只渲染子集。 */
const INTERJECTION_ZH_MAP: { en: string; zh: string }[] = [
  { en: "laughs", zh: "笑声" },
  { en: "chuckle", zh: "轻笑" },
  { en: "coughs", zh: "咳嗽" },
  { en: "clear-throat", zh: "清嗓" },
  { en: "groans", zh: "呻吟" },
  { en: "breath", zh: "换气" },
  { en: "pant", zh: "喘气" },
  { en: "inhale", zh: "吸气" },
  { en: "exhale", zh: "呼气" },
  { en: "gasps", zh: "倒吸气" },
  { en: "sniffs", zh: "吸鼻子" },
  { en: "sighs", zh: "叹气" },
  { en: "snorts", zh: "喷鼻息" },
  { en: "burps", zh: "打嗝" },
  { en: "lip-smacking", zh: "咂嘴" },
  { en: "humming", zh: "哼唱" },
  { en: "hissing", zh: "嘶嘶声" },
  { en: "emm", zh: "嗯" },
  { en: "sneezes", zh: "喷嚏" },
];

const PAUSE_QUICK_SECONDS = [0.5, 1, 2];
const PAUSE_MIN_SECONDS = 0.01;
const PAUSE_MAX_SECONDS = 99.99;
/** 计数区 90% 阈值起提示接近上限（对照 t2i PromptForm 的字符计数样式）。 */
const WARN_RATIO = 0.9;

interface Segment {
  text: string;
  kind?: MarkupHit["kind"];
}

/** 按 findMarkups 命中区间把文本切成「普通段 / 标记段」，驱动 backdrop 高亮层渲染。 */
function buildSegments(text: string, hits: MarkupHit[]): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;
  for (const hit of hits) {
    if (hit.start > cursor) segments.push({ text: text.slice(cursor, hit.start) });
    segments.push({ text: text.slice(hit.start, hit.end), kind: hit.kind });
    cursor = hit.end;
  }
  if (cursor < text.length || segments.length === 0) {
    segments.push({ text: text.slice(cursor) });
  }
  return segments;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  /** false 时不渲染「插入停顿」工具；空数组时不渲染语气词面板。 */
  supportsPause: boolean;
  interjections: string[];
  /** 每次变化聚焦文本框（炉台点空炉位「再开一单」时由页面 +1）。 */
  focusRequestKey?: number;
  /** 透传给 textarea（表单用它接 ⌘/Ctrl+Enter 提交，见 TtsPromptForm 的「⌘ Enter 也能提交」提示）。 */
  onKeyDown?: React.KeyboardEventHandler<HTMLTextAreaElement>;
}

/**
 * TTS 文本区：受控 textarea + 停顿/语气词可视化插入工具条 + 标记高亮 backdrop 层。
 * 产品要求「用户不手写语法」（见 ttsMarkup.ts 顶部注释）——所有标记只经这里的按钮插入。
 *
 * 高亮层用 backdrop 方案：一层 `aria-hidden` 的透明字色 div 叠在透明背景的 textarea
 * 之下，同字体度量 + `whitespace-pre-wrap` 让标记染色底与 textarea 里的真实文字对齐；
 * textarea 显式 `position:relative` + 更高层叠顺序，保证用户始终看到的是原生输入。
 */
export function TtsTextEditor({
  value,
  onChange,
  maxLength,
  supportsPause,
  interjections,
  focusRequestKey,
  onKeyDown,
}: Props) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const pendingSelectionRef = useRef<number | null>(null);

  const [pauseOpen, setPauseOpen] = useState(false);
  const [interjectionOpen, setInterjectionOpen] = useState(false);
  const [customSeconds, setCustomSeconds] = useState("1");

  // 插入后 onChange 是异步的（value 由父级受控）；等 DOM 真的拿到新文本再挪光标 +
  // 保持 focus，否则 setSelectionRange 会用旧文本长度算出错误位置。
  useEffect(() => {
    const pos = pendingSelectionRef.current;
    if (pos == null) return;
    pendingSelectionRef.current = null;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(pos, pos);
  }, [value]);

  useEffect(() => {
    if (!focusRequestKey) return;
    textareaRef.current?.focus();
  }, [focusRequestKey]);

  function insertAtCursor(markup: string) {
    const el = textareaRef.current;
    const cursor = el ? el.selectionStart ?? value.length : value.length;
    const result = insertMarkup(value, cursor, markup);
    pendingSelectionRef.current = result.cursor;
    onChange(result.text);
  }

  function handleInsertPause(seconds: number) {
    insertAtCursor(buildPauseMarkup(seconds));
    setPauseOpen(false);
  }

  // 空字符串 Number("")===0 会被 clamp 成 0.01 静默插入——必须先拦空输入
  //（reviewer Minor #2）；按钮同时按此禁用，双保险。
  const customSecondsValid =
    customSeconds.trim() !== "" && Number.isFinite(Number(customSeconds));

  function handleInsertCustomPause() {
    if (!customSecondsValid) return;
    const clamped = Math.min(
      PAUSE_MAX_SECONDS,
      Math.max(PAUSE_MIN_SECONDS, Number(customSeconds)),
    );
    handleInsertPause(clamped);
  }

  function handleInsertInterjection(word: string) {
    insertAtCursor(`(${word})`);
    setInterjectionOpen(false);
  }

  function handleScroll(e: React.UIEvent<HTMLTextAreaElement>) {
    if (backdropRef.current) backdropRef.current.scrollTop = e.currentTarget.scrollTop;
  }

  const hits = findMarkups(value);
  const hasUnsupportedPause = !supportsPause && hits.some((h) => h.kind === "pause");
  const hasUnsupportedInterjection =
    interjections.length === 0 && hits.some((h) => h.kind === "interjection");
  const showUnsupportedWarning = hasUnsupportedPause || hasUnsupportedInterjection;

  const availableInterjections = INTERJECTION_ZH_MAP.filter((item) =>
    interjections.includes(item.en),
  );

  const segments = buildSegments(value, hits);

  const valueLength = countUnicodeCodePoints(value.trim());
  const overLimit = valueLength > maxLength;
  const nearLimit = !overLimit && valueLength >= Math.floor(maxLength * WARN_RATIO);

  return (
    <div className="flex flex-col gap-2">
      {showUnsupportedWarning && (
        <Alert variant="warning" icon={<AlertTriangle size={14} strokeWidth={2} />}>
          当前模型不支持停顿/语气词标记，将按普通文字朗读
        </Alert>
      )}

      {(supportsPause || interjections.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {supportsPause && (
            <Popover.Root open={pauseOpen} onOpenChange={setPauseOpen}>
              <Popover.Trigger asChild>
                <Button
                  type="button"
                  variant="anvil"
                  size="sm"
                  iconLeft={<Timer size={13} strokeWidth={1.75} />}
                >
                  插入停顿
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  align="start"
                  sideOffset={6}
                  className="z-50 w-56 rounded-lg border border-border bg-surface p-2.5 shadow-elev-3"
                >
                  <p className="px-0.5 pb-1.5 text-2xs font-semibold uppercase tracking-[0.1em] text-fg-subtle">
                    停顿秒数
                  </p>
                  <div className="flex gap-1.5">
                    {PAUSE_QUICK_SECONDS.map((seconds) => (
                      <button
                        key={seconds}
                        type="button"
                        onClick={() => handleInsertPause(seconds)}
                        className="flex-1 rounded-md border border-border bg-surface-2 py-1.5 text-sm text-fg transition-colors duration-instant hover:border-spark-500/50 hover:bg-spark-500/10"
                      >
                        {seconds} 秒
                      </button>
                    ))}
                  </div>
                  <div className="mt-2 flex items-center gap-1.5">
                    <input
                      type="number"
                      min={PAUSE_MIN_SECONDS}
                      max={PAUSE_MAX_SECONDS}
                      step={0.01}
                      value={customSeconds}
                      onChange={(e) => setCustomSeconds(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleInsertCustomPause();
                        }
                      }}
                      aria-label="自定义停顿秒数"
                      className="min-w-0 flex-1 rounded-md border border-border bg-surface-2 px-2 py-1.5 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-spark-500/20 focus:border-spark-500"
                    />
                    <Button
                      type="button"
                      variant="anvil"
                      size="sm"
                      className="shrink-0"
                      disabled={!customSecondsValid}
                      onClick={handleInsertCustomPause}
                    >
                      插入
                    </Button>
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          )}

          {interjections.length > 0 && (
            <Popover.Root open={interjectionOpen} onOpenChange={setInterjectionOpen}>
              <Popover.Trigger asChild>
                <Button
                  type="button"
                  variant="anvil"
                  size="sm"
                  iconLeft={<Smile size={13} strokeWidth={1.75} />}
                >
                  语气词
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  align="start"
                  sideOffset={6}
                  className="z-50 w-64 rounded-lg border border-border bg-surface p-2.5 shadow-elev-3"
                >
                  <p className="px-0.5 pb-1.5 text-2xs font-semibold uppercase tracking-[0.1em] text-fg-subtle">
                    语气词
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {availableInterjections.map((item) => (
                      <button
                        key={item.en}
                        type="button"
                        onClick={() => handleInsertInterjection(item.en)}
                        className="rounded-md border border-border bg-surface-2 py-1.5 text-xs text-fg transition-colors duration-instant hover:border-ember-500/50 hover:bg-ember-500/10"
                      >
                        {item.zh}
                      </button>
                    ))}
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          )}
        </div>
      )}

      <div className="relative">
        {/* 两层都加 scrollbar-gutter:stable：Windows/Linux 经典（非 overlay）滚动条
            出现时会挤掉 ~15px 内容宽度，backdrop（overflow-hidden 永不出滚动条）不挤，
            两层换行位置错开 → 高亮盖错行。stable 让两层无论滚动条是否出现都预留同宽
            gutter（overlay 滚动条平台 gutter=0，两层同样相等），可用内容宽度恒等。
            选这个方案而非强制 overflow-y-scroll：不在无溢出时渲染一条空滚动条。 */}
        <div
          ref={backdropRef}
          aria-hidden="true"
          data-testid="tts-markup-highlight"
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden whitespace-pre-wrap break-words rounded-sm border border-transparent px-4 py-3 text-base font-sans text-transparent [scrollbar-gutter:stable]"
        >
          {segments.map((seg, i) =>
            seg.kind ? (
              <span
                key={i}
                data-markup-kind={seg.kind}
                className={cx(
                  "rounded-[3px]",
                  seg.kind === "pause" ? "bg-spark-500/25" : "bg-ember-500/25",
                )}
              >
                {seg.text}
              </span>
            ) : (
              <span key={i}>{seg.text}</span>
            ),
          )}
          {value.endsWith("\n") ? " " : ""}
        </div>
        <Textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onScroll={handleScroll}
          rows={6}
          placeholder="输入要合成的文本…用上方工具条插入停顿或语气词，让声音更有表现力"
          aria-invalid={overLimit || undefined}
          style={{ minHeight: 160, backgroundColor: "transparent" }}
          className={cx(
            "relative z-10 [scrollbar-gutter:stable]",
            overLimit && "border-error focus:border-error focus:ring-error/20",
          )}
        />
        <div
          className={cx(
            "pointer-events-none absolute bottom-2 right-3 z-20 select-none text-[10px] tabular",
            overLimit ? "text-error" : nearLimit ? "text-warning" : "text-fg-subtle/80",
          )}
        >
          {valueLength}/{maxLength}
          {overLimit ? `（已超 ${valueLength - maxLength} 字，请删减后再提交）` : ""}
        </div>
      </div>
    </div>
  );
}
