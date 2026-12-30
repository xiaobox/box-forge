import * as Popover from "@radix-ui/react-popover";
import { AtSign } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { Button, Textarea } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { mentionCandidates, mentionLabelOf, type MentionCandidate } from "../lib/mentions";
import {
  applyDisplayEdit,
  displayToStoredIndex,
  expandToMentions,
  insertMention,
  mentionQueryAt,
  snapCaret,
  storedToDisplayIndex,
  toDisplay,
  type DisplayModel,
  type EditResult,
} from "../lib/promptTokens";
import { canvasShortcut, isApplePlatform } from "../lib/shortcuts";
import { IDLE_COMMIT_MS, TEXT_MAX } from "../lib/textLimits";
import { useCanvasDocument } from "../store/useCanvasDocument";
import { READONLY_FOCUS_CLASS } from "./fieldStyles";
import { MentionMenu } from "./MentionMenu";
import {
  breakMerge,
  recordEdit,
  startHistory,
  stepHistory,
  type EditKind,
  type HistoryPoint,
  type PromptHistory,
} from "./promptHistory";
import { useDraftCommit } from "./useDraftCommit";

interface MenuState {
  /** 「@」在显示串里的位置。 */
  start: number;
  /** 打过的查询词末尾：光标挪回查询词中间时按光标前的字筛选，选中后仍换掉整个查询词。 */
  end: number;
  query: string;
  active: number;
}

function pointOf(result: EditResult): HistoryPoint {
  return { stored: result.stored, caret: displayToStoredIndex(result.model, result.caret) };
}

type Piece = { kind: "text"; text: string } | { kind: "mention"; text: string; invalid: boolean } | { kind: "anchor" };

/** 高亮层的内容：文字、引用铺底色的片段，以及候选浮层的锚点（`@` 所在位置）。 */
function pieces(model: DisplayModel, anchorAt: number | null): Piece[] {
  const out: Piece[] = [];
  let cursor = 0;
  const pushText = (end: number) => {
    if (anchorAt !== null && anchorAt >= cursor && anchorAt < end) {
      if (anchorAt > cursor) out.push({ kind: "text", text: model.display.slice(cursor, anchorAt) });
      out.push({ kind: "anchor" });
      out.push({ kind: "text", text: model.display.slice(anchorAt, end) });
    } else if (end > cursor) {
      out.push({ kind: "text", text: model.display.slice(cursor, end) });
    }
    cursor = end;
  };
  for (const span of model.spans) {
    pushText(span.start);
    out.push({ kind: "mention", text: model.display.slice(span.start, span.end), invalid: span.view.invalid });
    cursor = span.end;
  }
  pushText(model.display.length);
  if (model.display.endsWith("\n")) out.push({ kind: "text", text: " " });
  return out;
}

interface Props {
  nodeId: string;
  /** 存储串（含标记原文）。 */
  value: string;
  readonly: boolean;
  placeholder: string;
  /** 与 DraftField 同一约定：返回 false = 没收下，留着草稿。 */
  onCommit: (value: string) => boolean | void;
}

/**
 * 提示词编辑器（spec §6.5 / 第一部分 C6）：文本框里显示「@标签」，背后高亮层给引用铺底色；输入 @ 弹出上游候选。
 * 编辑一律经 applyDisplayEdit 换算回存储串（碰到引用整段删、不拆开）；草稿与停顿即存同 DraftField（useDraftCommit）。
 * 框内撤销 / 重做走自己的历史（promptHistory），撤回来的引用仍是引用。
 */
export function PromptEditor({ nodeId, value, readonly, placeholder, onCommit }: Props) {
  const snapshot = useCanvasDocument((s) => s.snapshot);
  const labelOf = useMemo(() => mentionLabelOf(snapshot, nodeId), [snapshot, nodeId]);
  const candidates = useMemo(() => mentionCandidates(snapshot, nodeId), [snapshot, nodeId]);
  const draft = useDraftCommit(value, onCommit, { idleCommitMs: IDLE_COMMIT_MS });
  const model = useMemo(() => toDisplay(draft.shown, labelOf), [draft.shown, labelOf]);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const pendingCaret = useRef<number | null>(null);
  /** 上一次光标位置：方向键挪进引用时据此判断从哪边进来；鼠标点击时清空（落在近的一边）。 */
  const lastCaret = useRef<number | null>(null);
  const history = useRef<PromptHistory | null>(null);
  const listId = useId();
  const filtered = menu
    ? candidates.filter((c) => c.label.toLowerCase().includes(menu.query.toLowerCase()))
    : [];
  const active = menu ? Math.min(menu.active, Math.max(0, filtered.length - 1)) : 0;

  // 换算后的光标（整段删掉引用、插入引用后）在文本框拿到新值之后再放
  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    const el = textareaRef.current;
    if (caret === null || !el) return;
    pendingCaret.current = null;
    el.setSelectionRange(caret, caret);
    lastCaret.current = caret;
  });

  // 浏览器菜单（编辑 → 撤销、右键撤销）发来的撤销 / 重做也走这份历史；监听器只挂一次，调用最新一次渲染的 step。
  // 组字中按 ⌘Z 浏览器也会发来：一律拦下（原生撤销会把引用还原成普通文字），但组字中不撤（改写文本框会打断输入法）
  const stepRef = useRef<(direction: "undo" | "redo") => void>(() => undefined);
  useLayoutEffect(() => {
    stepRef.current = (direction) => {
      if (!draft.isComposing()) step(direction);
    };
  });
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const onBeforeInput = (event: InputEvent) => {
      if (event.inputType !== "historyUndo" && event.inputType !== "historyRedo") return;
      event.preventDefault();
      if (!event.isComposing) stepRef.current(event.inputType === "historyUndo" ? "undo" : "redo");
    };
    el.addEventListener("beforeinput", onBeforeInput);
    return () => el.removeEventListener("beforeinput", onBeforeInput);
  }, []);

  /** 此刻的光标（存储串里的位置）：最近一次看到的光标，没有时在末尾。 */
  function storedCaret(): number {
    return displayToStoredIndex(model, lastCaret.current ?? model.display.length);
  }

  /** 当前历史；存储串被别处改过（停顿存上之外的外部改动、画布撤销）就从此刻重新开始。 */
  function syncedHistory(): PromptHistory {
    const current = history.current;
    if (current && current.points[current.index].stored === draft.shown) return current;
    return startHistory({ stored: draft.shown, caret: storedCaret() });
  }

  function refreshMenu(next: DisplayModel, caret: number) {
    if (draft.isComposing()) return;
    const hit = mentionQueryAt(next, caret);
    if (!hit || candidates.length === 0) {
      setMenu(null);
      return;
    }
    // 接着同一个「@」打字或删字：查询词末尾随之伸缩，不短于光标
    const grown = next.display.length - model.display.length;
    const end = menu?.start === hit.start ? Math.min(next.display.length, Math.max(caret, menu.end + grown)) : caret;
    setMenu({ start: hit.start, end, query: hit.query, active: 0 });
  }

  /** 收下一次编辑：超过上限不生效；记进历史、改草稿、放好光标。 */
  function apply(result: EditResult, kind: EditKind, placeCaret: boolean) {
    if ([...result.stored].length > TEXT_MAX) return false;
    history.current = recordEdit(syncedHistory(), pointOf(result), kind, Date.now(), storedCaret());
    draft.change(result.stored);
    if (placeCaret) pendingCaret.current = result.caret;
    lastCaret.current = result.caret;
    return true;
  }

  function editKind(result: EditResult, value: string, inputType: string): EditKind {
    if (draft.isComposing()) return "compose";
    const structural = result.model.display !== value || result.model.spans.length !== model.spans.length;
    if (structural || inputType.startsWith("insertFrom")) return "other";
    const delta = result.stored.length - draft.shown.length;
    return delta > 0 ? "insert" : delta < 0 ? "delete" : "other";
  }

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const { value, selectionStart } = event.target;
    const result = applyDisplayEdit(draft.shown, labelOf, value, selectionStart);
    const inputType = (event.nativeEvent as Partial<InputEvent>).inputType ?? "";
    if (!apply(result, editKind(result, value, inputType), result.model.display !== value)) return;
    refreshMenu(result.model, result.caret);
  }

  function step(direction: "undo" | "redo") {
    const moved = stepHistory(syncedHistory(), direction);
    if (!moved) return;
    history.current = moved.history;
    draft.change(moved.point.stored);
    const caret = storedToDisplayIndex(toDisplay(moved.point.stored, labelOf), moved.point.caret);
    pendingCaret.current = caret;
    lastCaret.current = caret;
    setMenu(null);
  }

  function handleSelect() {
    const el = textareaRef.current;
    // 刚改过、还没重渲染（文本框里已是新值）：光标由 handleChange 处理
    if (!el || el.value !== model.display || draft.isComposing()) return;
    if (el.selectionStart !== el.selectionEnd) {
      lastCaret.current = el.selectionEnd;
      return;
    }
    const caret = snapCaret(model, el.selectionStart, lastCaret.current);
    if (caret !== el.selectionStart) el.setSelectionRange(caret, caret);
    lastCaret.current = caret;
    if (!menu) return;
    // 光标在查询词里移动：按光标前的字重新筛选；移出查询词就收起
    const hit = mentionQueryAt(model, caret);
    if (!hit || hit.start !== menu.start || caret > menu.end) setMenu(null);
    else if (hit.query !== menu.query) setMenu({ ...menu, query: hit.query, active: 0 });
  }

  function choose(candidate: MentionCandidate) {
    if (!menu) return;
    const range = { start: menu.start, end: Math.min(menu.end, model.display.length) };
    apply(insertMention(draft.shown, labelOf, range, candidate.target), "other", true);
    setMenu(null);
  }

  function openMention() {
    const el = textareaRef.current;
    // 输入法组字中改写文本框会打断组字
    if (!el || draft.isComposing()) return;
    // 按钮按下时不抢焦点：正在编辑就插在光标处、接着这一段；没在编辑（还没放过光标）就聚焦（开始一段编辑）、加在末尾
    const editing = document.activeElement === el;
    if (!editing) el.focus();
    const caret = editing ? snapCaret(model, el.selectionStart, null) : model.display.length;
    const nextDisplay = `${model.display.slice(0, caret)}@${model.display.slice(caret)}`;
    if (apply(applyDisplayEdit(draft.shown, labelOf, nextDisplay, caret + 1), "other", true)) {
      setMenu({ start: caret, end: caret + 1, query: "", active: 0 });
    }
  }

  function handleCompositionStart() {
    draft.onCompositionStart();
    // 组字中不弹也不筛：先收起，组字结束按新字重新弹出
    setMenu(null);
    if (history.current) history.current = breakMerge(history.current);
    // 选区落在引用中间：先扩到整段引用，组字替换掉的就是整段，组字途中不必改写文本框（改写会打断输入法）
    const el = textareaRef.current;
    if (!el || el.selectionStart === el.selectionEnd) return;
    const range = expandToMentions(model, el.selectionStart, el.selectionEnd);
    if (range.start !== el.selectionStart || range.end !== el.selectionEnd) el.setSelectionRange(range.start, range.end);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || draft.isComposing()) return;
    const shortcut = canvasShortcut(event, isApplePlatform());
    if (shortcut) {
      event.preventDefault();
      step(shortcut);
      return;
    }
    if (menu) {
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && filtered.length > 0) {
        event.preventDefault();
        const move = event.key === "ArrowDown" ? 1 : -1;
        setMenu({ ...menu, active: (active + move + filtered.length) % filtered.length });
        return;
      }
      if ((event.key === "Enter" || event.key === "Tab") && filtered.length > 0) {
        event.preventDefault();
        choose(filtered[active]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setMenu(null);
        return;
      }
    }
    if (event.key === "Escape") {
      draft.cancel();
      event.currentTarget.blur();
    }
  }

  return (
    <div>
      <Popover.Root open={menu !== null} onOpenChange={(open) => !open && setMenu(null)}>
        <div className="relative">
          <div
            ref={backdropRef}
            aria-hidden
            // 运行前检查报引用失效时，问题清单按它找出标红的标签并在文本框里选中（problemFocus）
            data-prompt-backdrop
            className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words rounded-sm border border-transparent bg-surface-2 px-3 py-2 font-sans text-sm leading-relaxed text-transparent [scrollbar-gutter:stable]"
          >
            {pieces(model, menu?.start ?? null).map((piece, i) =>
              piece.kind === "anchor" ? (
                <Popover.Anchor key={i} asChild>
                  <span />
                </Popover.Anchor>
              ) : piece.kind === "mention" ? (
                <span
                  key={i}
                  data-mention
                  data-invalid={piece.invalid || undefined}
                  className={cx(
                    "rounded-sm ring-1 ring-inset",
                    piece.invalid ? "bg-error/15 ring-error/40" : "bg-spark-500/15 ring-spark-500/30",
                  )}
                >
                  {piece.text}
                </span>
              ) : (
                <span key={i}>{piece.text}</span>
              ),
            )}
          </div>
          <Textarea
            ref={textareaRef}
            compact
            rows={5}
            aria-label="提示词"
            data-inspector-field="prompt"
            // 多行文本框不能换成 combobox 角色：按文本框可用的自动完成属性声明候选列表
            aria-autocomplete="list"
            aria-haspopup="listbox"
            aria-controls={menu && filtered.length > 0 ? listId : undefined}
            aria-activedescendant={menu && filtered.length > 0 ? `${listId}-${active}` : undefined}
            placeholder={placeholder}
            readOnly={readonly}
            aria-readonly={readonly || undefined}
            value={model.display}
            onFocus={draft.onFocus}
            onChange={handleChange}
            onSelect={handleSelect}
            // React 的 onSelect 只在选区与它上次见到的不同才触发：光标被这里挪出引用后，再点回同一处就收不到。
            // 点击、按键抬起时各自再查一次（重复检查无害）
            onMouseDown={() => {
              lastCaret.current = null;
            }}
            onMouseUp={handleSelect}
            onKeyUp={handleSelect}
            onKeyDown={handleKeyDown}
            onCompositionStart={handleCompositionStart}
            onCompositionEnd={() => {
              draft.onCompositionEnd();
              const el = textareaRef.current;
              if (el) refreshMenu(model, el.selectionStart);
            }}
            onBlur={() => {
              setMenu(null);
              draft.finish();
            }}
            onScroll={(event) => {
              if (backdropRef.current) backdropRef.current.scrollTop = event.currentTarget.scrollTop;
            }}
            style={{ backgroundColor: "transparent" }}
            // block：行内的文本框底下会多出基线空隙，高亮层（铺满外层）会从文本框下沿露出来
            className={cx("relative block leading-relaxed [scrollbar-gutter:stable]", readonly && READONLY_FOCUS_CLASS)}
          />
        </div>
        <Popover.Portal>
          <Popover.Content
            side="bottom"
            align="start"
            sideOffset={4}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            // Esc 归文本框处理（只关候选、不丢字）：浮层在 document 捕获阶段先收到 Esc，自行关掉会让文本框以为
            // 没有候选，把这次 Esc 当成放弃编辑
            onEscapeKeyDown={(event) => event.preventDefault()}
            // 候选浮层自身可聚焦：按在它的空白或滚动条上也不让文本框失焦（失焦会存一次并关掉候选）
            onMouseDown={(event) => event.preventDefault()}
            className="forge-scroll-thin z-50 max-h-64 w-64 overflow-y-auto rounded-lg border border-border bg-surface shadow-elev-3 animate-in fade-in-0 zoom-in-95"
          >
            <MentionMenu
              id={listId}
              candidates={filtered}
              query={menu?.query ?? ""}
              active={active}
              onChoose={choose}
              onHover={(index) => setMenu((current) => (current ? { ...current, active: index } : current))}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {!readonly && (
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <p className="text-2xs text-fg-subtle">
            {candidates.length > 0 ? "输入 @ 引用上游的文字或图片" : "连入文字或图片后，可以在这里用 @ 引用"}
          </p>
          <Button
            type="button"
            variant="anvil"
            size="sm"
            aria-label="引用上游"
            disabled={candidates.length === 0}
            iconLeft={<AtSign size={13} strokeWidth={1.75} />}
            onMouseDown={(event) => event.preventDefault()}
            onClick={openMention}
          >
            引用
          </Button>
        </div>
      )}
    </div>
  );
}
