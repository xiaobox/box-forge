import { useCanvasEditor } from "../../editor/CanvasEditorContext";
import { useRemoveRef } from "../../hooks/useRemoveRef";
import { refListKeys, type AttachRule } from "../../lib/attachRules";
import type { Ref } from "../../types";
import { AddAttachment, AttachError } from "./AddAttachment";
import { RefTile } from "./RefTile";

interface Props {
  nodeId: string;
  slot: "images" | "refs";
  refs: Ref[];
  title: string;
  rule: AttachRule;
  readonly: boolean;
}

/** 编号图片横排（浮层里唯一横向滚动的一栏）：图1、图2… 与提示词里的称呼一致（第一部分 C6）。 */
export function ImageStrip({ nodeId, slot, refs, title, rule, readonly }: Props) {
  const { templateEdit = false } = useCanvasEditor();
  const locked = readonly || templateEdit;
  const remove = useRemoveRef(nodeId, slot);
  const keys = refListKeys(refs);
  // 换了上限更小的模型：已有的张数超过上限时标红（运行前检查报「图片太多」，这里先看得出来）
  const over = rule.limit > 0 && refs.length > rule.limit;
  return (
    <div data-inspector-field={slot}>
      <div className="flex items-center justify-between text-2xs text-fg-subtle">
        <span>{title}</span>
        {rule.limit > 0 && (
          <span className={over ? "tabular-nums text-error" : "tabular-nums"}>{`${refs.length} / ${rule.limit}`}</span>
        )}
      </div>
      {locked && refs.length === 0 ? (
        <p className="mt-1.5 text-xs text-fg-subtle">未放入</p>
      ) : (
        <div className="forge-scroll-thin mt-1.5 flex gap-2 overflow-x-auto pb-1">
          {refs.map((ref, index) => (
            <RefTile key={keys[index]} value={ref} label={`图${index + 1}`} readonly={readonly} onRemove={() => remove(index, ref)} />
          ))}
          {!locked && <AddAttachment nodeId={nodeId} slot={slot} label={title} rule={rule} />}
        </div>
      )}
      <AttachError nodeId={nodeId} slot={slot} />
    </div>
  );
}
