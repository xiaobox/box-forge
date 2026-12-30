import { ChevronDown, Plus, Trash2 } from "lucide-react";
import type { MultiPromptRow } from "../../../lib/types";
import { countUnicodeCodePoints } from "../../../lib/textLength";
import { Input, SectionLabel, Textarea } from "../../components/forge";
import { MULTI_SHOT_MAX, MULTI_SHOT_MIN, MULTI_SHOT_PROMPT_MAX, makeShotRow } from "../lib/multiShot";

/**
 * Kling-O3 多镜头自定义模式编辑器 —— 仅 selectedModel.supports_multi_shot=true 出现。
 *
 * 默认收起；点击进入「未启用」展开态，再勾「启用」才开始编辑分镜。multiShotEnabled=false
 * 时所有镜头编辑控件 disabled，submit 也不带 multi_shot key（hook 内 gate）。
 *
 * 上游协议（AstraFlow Kling-O3 文档）：
 * - 1-6 个镜头，每个 prompt ≤ 512 字（上下限与提交校验同源：../lib/multiShot）
 * - duration 字段是 string，不是 int —— 提交前 buildVideoRequest 内 String(value)
 * - 所有镜头时长之和必须等于总时长 —— 2026-05-26 实证后 buildVideoRequest 已硬拦
 *   （shared/generation-requests/video.ts，sum != duration 直接报错不发请求），本组件提示文案与提交行为保持一致
 * - 文档说「multi_shot=true 时 input.prompt 无效」；UI 视觉提示主 prompt 被忽略
 *   （锁定 textarea 在父组件 PromptForm 内处理）
 * - 行 key 用 MultiPromptRow.id（makeShotRow 生成,提交时剥离）—— key=index
 *   时删中间行会让 React 按位复用 DOM,后续行焦点/输入法状态错位
 */

/** 页面形态的文案与抽取前逐字一致；紧凑形态（画布浮层）不出现英文词。镜头数上下限取自 ../lib/multiShot（与提交校验同源）。 */
const COPY = {
  page: {
    open: "多镜头自定义 · multi-shot",
    openHint: `把一次生成拆成 ${MULTI_SHOT_MIN}-${MULTI_SHOT_MAX} 个连续镜头，每镜头独立 prompt + 时长`,
    title: "多镜头自定义 · multi-shot",
    enable: "启用多镜头模式",
    enableHint: "· 启用后主提示词被忽略，模型按下面分镜逐段生成",
    placeholder: "该镜头的画面描述 — 可用 <<<image_1>>> 引用上方参考图",
  },
  compact: {
    open: "多镜头",
    openHint: `把一次生成拆成 ${MULTI_SHOT_MIN}–${MULTI_SHOT_MAX} 个连续镜头，每一镜单独写画面和时长`,
    title: "多镜头",
    enable: "启用多镜头",
    enableHint: "启用后上面的提示词不参与，按下面的分镜逐段生成",
    placeholder: "这一镜的画面与动作",
  },
} as const;

interface Props {
  show: boolean;
  setShow: (v: boolean) => void;
  enabled: boolean;
  setEnabled: (v: boolean) => void;
  shots: MultiPromptRow[];
  setShots: (rows: MultiPromptRow[]) => void;
  /** 父组件传入：当前 params.duration 总时长（用于显示 sum vs total 对比）。 */
  totalDuration: number;
  /** 段落编号；父组件按其它 section 出现与否动态计算。 */
  sectionIndex: string;
  /** compact = 画布浮层：展开后标题用行内标签，不出现 SectionLabel 的通栏分隔线；文案不带英文词，
   *  分镜输入框与秒数框用紧凑尺寸（秒数框 36px 高）；折叠 / 展开、分镜增删改行为与页面形态一致。
   *  默认 page（生成页，DOM 逐字不变）。 */
  variant?: "page" | "compact";
}

export function MultiShotEditor({
  show,
  setShow,
  enabled,
  setEnabled,
  shots,
  setShots,
  totalDuration,
  sectionIndex,
  variant = "page",
}: Props) {
  const compact = variant === "compact";
  const copy = COPY[compact ? "compact" : "page"];
  if (!show) {
    return (
      <button
        type="button"
        onClick={() => setShow(true)}
        data-params-variant={compact ? "compact" : undefined}
        className={
          "inline-flex items-center gap-1.5 self-start rounded-full border " +
          "border-border/60 bg-surface-2/30 px-3 py-1.5 text-2xs text-fg-muted " +
          "transition-colors duration-instant hover:border-ember-500/40 " +
          "hover:bg-ember-500/[0.08] hover:text-ember-text"
        }
        title={copy.openHint}
      >
        <Plus size={11} strokeWidth={2} />
        {compact ? (
          <>{copy.open}（可选）</>
        ) : (
          <>
            {copy.open}
            <span className="text-fg-subtle/70">·</span>
            <span className="text-fg-subtle/80">可选</span>
          </>
        )}
      </button>
    );
  }

  const sum = shots.reduce((acc, s) => acc + (Number.isFinite(s.duration) ? s.duration : 0), 0);
  const sumMatches = sum === totalDuration;

  function updateShot(idx: number, patch: Partial<MultiPromptRow>) {
    const next = shots.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    setShots(next);
  }

  function addShot() {
    if (shots.length >= MULTI_SHOT_MAX) return;
    setShots([...shots, makeShotRow({ duration: 1 })]);
  }

  function removeShot(idx: number) {
    if (shots.length <= MULTI_SHOT_MIN) return;
    setShots(shots.filter((_, i) => i !== idx));
  }

  return (
    <section data-params-variant={compact ? "compact" : undefined}>
      <div className="flex items-center justify-between gap-2">
        {compact ? (
          <span className="text-xs font-medium text-fg-muted">{copy.title}</span>
        ) : (
          <SectionLabel index={sectionIndex} label={copy.title} />
        )}
        <button
          type="button"
          onClick={() => setShow(false)}
          className="text-2xs text-fg-subtle hover:text-fg-muted"
          title="折叠多镜头编辑（已填内容会保留）"
        >
          <ChevronDown size={14} strokeWidth={1.75} className="rotate-180" />
        </button>
      </div>

      {compact ? (
        <label className="mt-2 flex items-start gap-2 text-xs text-fg-muted">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-ember-500"
          />
          <span className="flex flex-col gap-0.5">
            <span className="text-fg">{copy.enable}</span>
            <span className="text-2xs text-fg-subtle">{copy.enableHint}</span>
          </span>
        </label>
      ) : (
        <label className="mt-3 inline-flex items-center gap-2 text-[12px] text-fg-muted">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-3.5 w-3.5 cursor-pointer accent-ember-500"
          />
          {copy.enable}
          <span className="text-2xs text-fg-subtle">{copy.enableHint}</span>
        </label>
      )}

      <div
        className={
          "mt-3 flex flex-col gap-2.5 transition-opacity duration-instant " +
          (enabled ? "opacity-100" : "pointer-events-none opacity-40")
        }
      >
        {shots.map((shot, idx) => {
          const promptLength = countUnicodeCodePoints(shot.prompt.trim());
          const overLimit = promptLength > MULTI_SHOT_PROMPT_MAX;
          return (
            <div
              key={shot.id}
              data-shot-id={shot.id}
              className="flex items-start gap-2 rounded-md border border-border/50 bg-surface-2/30 p-2.5"
            >
              <span className="mt-2 select-none font-mono text-2xs text-fg-subtle">
                {String(idx + 1).padStart(2, "0")}
              </span>
              <div className="flex flex-1 flex-col gap-1.5">
                <Textarea
                  compact={compact}
                  value={shot.prompt}
                  onChange={(e) => updateShot(idx, { prompt: e.target.value })}
                  placeholder={copy.placeholder}
                  rows={2}
                  disabled={!enabled}
                  style={{ minHeight: compact ? 44 : 52 }}
                  aria-invalid={overLimit || undefined}
                  className={overLimit ? "border-error focus:border-error focus:ring-error/20" : ""}
                />
                <div className="flex items-center justify-between text-2xs">
                  <span className={overLimit ? "text-error" : "text-fg-subtle/80"}>
                    {promptLength}/{MULTI_SHOT_PROMPT_MAX}
                    {overLimit
                      ? `（超 ${promptLength - MULTI_SHOT_PROMPT_MAX} 字）`
                      : ""}
                  </span>
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1.5">
                <Input
                  dense={compact}
                  type="number"
                  min={1}
                  max={Math.max(1, totalDuration)}
                  value={shot.duration}
                  disabled={!enabled}
                  onChange={(e) => {
                    const n = Number.parseInt(e.target.value, 10);
                    updateShot(idx, { duration: Number.isFinite(n) && n > 0 ? n : 1 });
                  }}
                  className={compact ? "w-14 text-center" : "w-16 text-center"}
                />
                <span className="text-2xs text-fg-subtle">秒</span>
              </div>
              <button
                type="button"
                onClick={() => removeShot(idx)}
                disabled={!enabled || shots.length <= MULTI_SHOT_MIN}
                className={
                  "mt-1 rounded-md p-1.5 text-fg-subtle transition-colors duration-instant " +
                  "hover:bg-error/10 hover:text-error disabled:cursor-not-allowed " +
                  "disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-fg-subtle"
                }
                title={
                  shots.length <= MULTI_SHOT_MIN
                    ? "至少保留 1 个分镜"
                    : "删除该分镜"
                }
              >
                <Trash2 size={12} strokeWidth={1.75} />
              </button>
            </div>
          );
        })}

        <div className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={addShot}
            disabled={!enabled || shots.length >= MULTI_SHOT_MAX}
            className={
              "inline-flex items-center gap-1.5 rounded-md border border-dashed " +
              "border-border/60 px-3 py-1.5 text-2xs text-fg-muted " +
              "transition-colors duration-instant hover:border-ember-500/40 " +
              "hover:bg-ember-500/[0.08] hover:text-ember-text disabled:cursor-not-allowed " +
              "disabled:opacity-40 disabled:hover:border-border/60 disabled:hover:bg-transparent " +
              "disabled:hover:text-fg-muted"
            }
          >
            <Plus size={11} strokeWidth={2} />
            {compact ? (
              <>添加一镜（{shots.length} / {MULTI_SHOT_MAX}）</>
            ) : (
              <>添加一镜头（已 {shots.length} / {MULTI_SHOT_MAX}）</>
            )}
          </button>
          <span
            className={
              "text-2xs " + (sumMatches ? "text-fg-subtle" : "text-warning")
            }
            title={
              sumMatches
                ? "分镜时长之和等于总时长"
                : "分镜时长之和必须等于总时长，否则无法提交"
            }
          >
            {compact ? (
              <>
                合计 {sum} 秒{sumMatches ? "" : ` · 与总时长 ${totalDuration} 秒不一致`}
              </>
            ) : (
              <>
                分镜总时长 {sum} 秒
                {sumMatches ? " ✓" : ` ⚠ 与总时长 ${totalDuration} 秒不等`}
              </>
            )}
          </span>
        </div>
      </div>
    </section>
  );
}
