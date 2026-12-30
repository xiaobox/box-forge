import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect, useMemo, useRef } from "react";
import { cx } from "../../../../shared/components/forge/utils";
import { useCanvasEditor } from "../../editor/CanvasEditorContext";
import { useSourceText } from "../../hooks/useSourceValue";
import type { GenerateNode } from "../../lib/generateNodes";
import { moveTextOps } from "../../lib/generateOps";
import { NODE_SPECS } from "../../lib/nodeRegistry";
import { parsePrompt } from "../../lib/promptTokens";
import { textOrderSources } from "../../lib/upstream";
import { useCanvasDocStore, useCanvasDocument } from "../../store/useCanvasDocument";
import type { CanvasNode } from "../../types";

type Delta = -1 | 1;

const MOVE = { [-1]: { name: "左移", Icon: ChevronLeft }, [1]: { name: "右移", Icon: ChevronRight } } as const;

// 与图片格 RefTile 的悬停按钮同一个样子：平时隐藏，悬停整张卡或键盘聚焦卡内任一按钮时两个方向一起出现
const MOVE_BUTTON =
  "inline-flex h-5 w-5 items-center justify-center rounded-sm bg-surface/90 text-fg-muted opacity-0 transition-opacity duration-instant hover:text-fg focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 group-hover:opacity-100 group-focus-within:opacity-100";

interface TileProps {
  edgeId: string;
  sourceId: string;
  source: CanvasNode;
  referenced: boolean;
  canLeft: boolean;
  canRight: boolean;
  readonly: boolean;
  onMove: (edgeId: string, delta: Delta) => void;
}

/** 一段上游文字：与图片格同高的小卡，格里两行摘录（悬停看全文），下方来源名（同图片格的来源行）。 */
function TextTile({ edgeId, sourceId, source, referenced, canLeft, canRight, readonly, onMove }: TileProps) {
  const { canvasId } = useCanvasEditor();
  const { text, pending } = useSourceText(canvasId, sourceId, source, true);
  const Icon = NODE_SPECS[source.type].icon;
  const moves = ([-1, 1] as const).filter((delta) => (delta < 0 ? canLeft : canRight));
  return (
    <li data-edge={edgeId} className="group w-32 shrink-0">
      <div data-text-tile className="relative flex h-16 flex-col overflow-hidden rounded-md border border-border bg-surface-2/50 p-1.5">
        {pending ? (
          <p className="text-xs leading-4 text-fg-subtle">正在读取…</p>
        ) : text ? (
          <p className="line-clamp-2 whitespace-pre-wrap break-words text-xs leading-4 text-fg" title={text}>
            {text}
          </p>
        ) : (
          <p className="line-clamp-2 text-xs leading-4 text-fg-subtle">{source.type === "gen_text" ? "运行后得到的文字" : "还没有内容"}</p>
        )}
        {referenced && (
          <span className="mt-auto self-start truncate rounded-sm bg-spark-500/15 px-1.5 py-px text-2xs leading-4 text-spark-text">
            已在提示词中引用
          </span>
        )}
        {!readonly && moves.length > 0 && (
          <span className="absolute right-1 top-1 flex gap-0.5">
            {moves.map((delta) => {
              const { name, Icon: Arrow } = MOVE[delta];
              return (
                <button
                  key={delta}
                  type="button"
                  data-move={delta}
                  aria-label={`${name}「${source.name}」`}
                  onClick={() => onMove(edgeId, delta)}
                  className={MOVE_BUTTON}
                >
                  <Arrow size={12} aria-hidden />
                </button>
              );
            })}
          </span>
        )}
      </div>
      <p className="mt-1 flex min-w-0 items-center gap-1 text-2xs text-fg-muted">
        <Icon size={11} strokeWidth={2} className="shrink-0" aria-hidden />
        <span className="min-w-0 truncate" title={source.name}>
          {source.name}
        </span>
      </p>
    </li>
  );
}

/**
 * 上游文字（spec §6.1 / §6.5）：按拼接顺序（text_order）横排成一栏小卡（与图片栏同一套横向滚动），
 * 可左移 / 右移调整顺序，标出已被 @ 引用的。
 * 连进来却不在拼接顺序里的文字连线不在这里（由 UnboundEdges 单独列出，调顺序对它们没有意义）。
 */
export function UpstreamTexts({ nodeId, node, readonly }: { nodeId: string; node: GenerateNode; readonly: boolean }) {
  const store = useCanvasDocStore();
  const snapshot = useCanvasDocument((s) => s.snapshot);
  const texts = useMemo(() => textOrderSources(snapshot, nodeId), [snapshot, nodeId]);
  const referenced = useMemo(() => {
    if (node.type === "gen_voice") return new Set<string>();
    return new Set(
      parsePrompt(node.data.prompt).flatMap((s) => (s.type === "mention" && s.target.kind === "node" ? [s.target.id] : [])),
    );
  }, [node]);
  const listRef = useRef<HTMLOListElement>(null);
  // 移动后焦点跟着那张卡：卡片换了位置（DOM 移动会丢焦点）、到头后按的那个按钮也不在了，都要放回去
  const pendingFocus = useRef<{ edgeId: string; delta: Delta } | null>(null);
  useLayoutEffect(() => {
    const pending = pendingFocus.current;
    pendingFocus.current = null;
    if (!pending) return;
    const tile = listRef.current?.querySelector<HTMLElement>(`[data-edge="${CSS.escape(pending.edgeId)}"]`);
    const button =
      tile?.querySelector<HTMLElement>(`[data-move="${pending.delta}"]`) ?? tile?.querySelector<HTMLElement>("[data-move]");
    button?.focus();
  }, [texts]);
  if (texts.length === 0) return null;
  const move = (edgeId: string, delta: Delta) => {
    const current = store.getState().snapshot.nodes[nodeId];
    if (!current || !("text_order" in current.data)) return;
    const ops = moveTextOps(nodeId, current.data, edgeId, delta);
    if (ops.length === 0) return;
    pendingFocus.current = { edgeId, delta };
    store.getState().commit(ops, { label: "调整文字顺序" });
  };
  return (
    <div data-inspector-field="text_order">
      <p className="text-2xs text-fg-subtle">
        {node.type === "gen_voice" ? "上游文字按顺序接在朗读正文后面" : "没被 @ 引用的文字按这个顺序接在提示词后面"}
      </p>
      <ol
        ref={listRef}
        aria-label="上游文字"
        // 只读时卡片里没有按钮：列表本身可聚焦，键盘照样能左右滚动
        tabIndex={readonly ? 0 : undefined}
        className={cx(
          "forge-scroll-thin mt-1.5 flex gap-2 overflow-x-auto pb-1",
          readonly && "rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40",
        )}
      >
        {texts.map(({ edgeId, sourceId, source }, index) => (
          <TextTile
            key={edgeId}
            edgeId={edgeId}
            sourceId={sourceId}
            source={source}
            referenced={referenced.has(sourceId)}
            canLeft={index > 0}
            canRight={index < texts.length - 1}
            readonly={readonly}
            onMove={move}
          />
        ))}
      </ol>
    </div>
  );
}
