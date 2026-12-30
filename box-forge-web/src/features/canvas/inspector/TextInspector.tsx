import { IDLE_COMMIT_MS, TEXT_MAX } from "../lib/textLimits";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import { DraftField } from "./DraftField";

const COPY = {
  text: { label: "文字", aria: "文字内容", placeholder: "写一段固定文字，连到生成节点作为输入", rows: 8, commit: "修改文字" },
  note: { label: "说明", aria: "便签内容", placeholder: "写给自己或同事看的说明，不参与运行", rows: 5, commit: "修改便签" },
} as const;

/** 文本 / 便签：多行正文，保留换行；停顿一下或离开输入框就存。 */
export function TextInspector({
  nodeId,
  kind,
  text,
  readonly,
}: {
  nodeId: string;
  kind: "text" | "note";
  text: string;
  readonly: boolean;
}) {
  const store = useCanvasDocStore();
  const copy = COPY[kind];
  return (
    <label className="block">
      <span className="text-xs font-medium text-fg-subtle">{copy.label}</span>
      <div className="mt-2">
        <DraftField
          multiline
          rows={copy.rows}
          idleCommitMs={IDLE_COMMIT_MS}
          maxLength={TEXT_MAX}
          aria-label={copy.aria}
          placeholder={copy.placeholder}
          readOnly={readonly}
          aria-readonly={readonly || undefined}
          value={text}
          onCommit={(value) =>
            store.getState().commit([{ op: "set", path: ["nodes", nodeId, "data", "text"], value }], { label: copy.commit })
          }
          className="leading-relaxed"
        />
      </div>
    </label>
  );
}
