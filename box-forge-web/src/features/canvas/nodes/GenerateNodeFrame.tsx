import type { ReactNode } from "react";
import { useCanvasEditor } from "../editor/CanvasEditorContext";
import { useGenerateNodeView } from "../hooks/useCanvasState";
import type { GenerateNode } from "../lib/generateNodes";
import { cardTone } from "../lib/nodeStatus";
import { GenerateBody } from "./bodies/GenerateBody";
import { NodeFrame } from "./NodeFrame";
import { NodeStatusBadge } from "./NodeStatusBadge";

interface Props {
  id: string;
  node: GenerateNode;
  selected: boolean;
  readonly?: boolean;
  ports?: ReactNode;
}

/**
 * 生成节点的卡片：状态描边、角标、主体共用这里订阅的一份本节点状态（每张卡片一个观察者；别的节点状态变了不重渲染，
 * 输入节点与便签不挂状态查询）。运行全部里等上游的节点只挂「等待中」角标，不描边、不盖遮罩（C24）。
 */
export function GenerateNodeFrame({ id, node, selected, readonly, ports }: Props) {
  const { canvasId } = useCanvasEditor();
  const { state, waitingUpstream } = useGenerateNodeView(canvasId, id);
  return (
    <NodeFrame
      type={node.type}
      name={node.name}
      selected={selected}
      readonly={readonly}
      status={cardTone(state, { waitingUpstream })}
      badge={<NodeStatusBadge node={node} state={state} waitingUpstream={waitingUpstream} />}
      ports={ports}
    >
      <GenerateBody id={id} node={node} state={state} waitingUpstream={waitingUpstream} />
    </NodeFrame>
  );
}
