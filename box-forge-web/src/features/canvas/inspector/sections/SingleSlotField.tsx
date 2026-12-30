import { useRemoveRef } from "../../hooks/useRemoveRef";
import type { AttachRule } from "../../lib/attachRules";
import type { AttachSlot } from "../../lib/generateOps";
import type { Ref } from "../../types";
import { AddAttachment, AttachError } from "./AddAttachment";
import { RefTile } from "./RefTile";

export type SingleSlot = Exclude<AttachSlot, "images" | "refs">;

interface Props {
  nodeId: string;
  slot: SingleSlot;
  /** 栏目标题：「首帧」「参考视频」「视频」。 */
  title: string;
  /** 缩略图左上角的角标（要放得进 64 宽的缩略图）。 */
  badge: string;
  /** 读屏与「添加」按钮里的叫法。 */
  label: string;
  value: Ref | null;
  readonly: boolean;
  /** 只读或模版编辑：空位不给添加入口。 */
  locked: boolean;
  rule: AttachRule;
}

/** 只放一件素材的位置：有素材显示缩略图（可移除 / 断开），没有给「添加」入口。视频节点各位置与文本节点的视频位共用。 */
export function SingleSlotField({ nodeId, slot, title, badge, label, value, readonly, locked, rule }: Props) {
  const remove = useRemoveRef(nodeId, slot);
  return (
    <div data-inspector-field={slot}>
      <p className="mb-1.5 text-2xs text-fg-subtle">{title}</p>
      {value ? (
        <RefTile value={value} label={badge} name={label} readonly={readonly} onRemove={() => remove(0, value)} />
      ) : locked ? (
        <p className="text-xs text-fg-subtle">未放入</p>
      ) : (
        <AddAttachment nodeId={nodeId} slot={slot} label={label} rule={rule} />
      )}
      <AttachError nodeId={nodeId} slot={slot} />
    </div>
  );
}
