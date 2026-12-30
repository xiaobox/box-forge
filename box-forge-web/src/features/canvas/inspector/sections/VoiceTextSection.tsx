import { useMemo } from "react";
import { useCanvasEditor } from "../../editor/CanvasEditorContext";
import { useSourceText } from "../../hooks/useSourceValue";
import { IDLE_COMMIT_MS, TEXT_MAX } from "../../lib/textLimits";
import { textOrderSources } from "../../lib/upstream";
import { useCanvasDocStore, useCanvasDocument } from "../../store/useCanvasDocument";
import type { CanvasNode, CanvasNodeOf } from "../../types";
import { DraftField } from "../DraftField";

function MergedPart({ sourceId, source }: { sourceId: string; source: CanvasNode }) {
  const { canvasId } = useCanvasEditor();
  const { text } = useSourceText(canvasId, sourceId, source, true);
  return text ? <p>{text}</p> : <p className="text-fg-subtle">{`（「${source.name}」还没有内容）`}</p>;
}

/** 语音节点的朗读正文（第一部分 C6）：本节点正文 + 上游文字按顺序合并（换行分隔，不加节点名）；正文里不支持 @。 */
export function VoiceTextSection({ nodeId, node, readonly }: { nodeId: string; node: CanvasNodeOf<"gen_voice">; readonly: boolean }) {
  const store = useCanvasDocStore();
  const snapshot = useCanvasDocument((s) => s.snapshot);
  const texts = useMemo(() => textOrderSources(snapshot, nodeId), [snapshot, nodeId]);
  return (
    <div className="space-y-2">
      <div data-inspector-field="text">
        <DraftField
          multiline
          rows={5}
          idleCommitMs={IDLE_COMMIT_MS}
          maxLength={TEXT_MAX}
          aria-label="朗读正文"
          placeholder="写要朗读的文字；连入的文字会按顺序接在后面"
          readOnly={readonly}
          aria-readonly={readonly || undefined}
          value={node.data.text}
          onCommit={(value) =>
            store.getState().commit([{ op: "set", path: ["nodes", nodeId, "data", "text"], value }], { label: "修改朗读正文" })
          }
          className="leading-relaxed"
        />
      </div>
      {texts.length > 0 && (
        <details className="rounded-md bg-surface-2/50 px-2.5 py-2 text-xs">
          <summary className="cursor-pointer text-fg-muted">实际会朗读的内容</summary>
          <div className="mt-1.5 space-y-1 whitespace-pre-wrap break-words leading-relaxed text-fg">
            {node.data.text.trim() && <p>{node.data.text}</p>}
            {texts.map(({ edgeId, sourceId, source }) => (
              <MergedPart key={edgeId} sourceId={sourceId} source={source} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
