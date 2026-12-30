import { Handle, Position, type NodeProps } from "@xyflow/react";
import { memo, type MouseEvent } from "react";
import { cx } from "../../../shared/components/forge/utils";
import { useCanvasEditor, useCanvasUi, useCanvasUiStore } from "../editor/CanvasEditorContext";
import { IN_HANDLE, OUT_HANDLE, type CanvasFlowNode } from "../editor/flowNodes";
import { ACCEPTS, isSourceReady } from "../lib/connectionRules";
import { isGenerateNode } from "../lib/generateNodes";
import { connectionHint } from "../lib/rejectionMessages";
import { GenerateNodeFrame } from "./GenerateNodeFrame";
import { NodeBody } from "./NodeBody";
import { NodeFrame } from "./NodeFrame";
import { UnfilledBadge } from "./NodeStatusBadge";

/**
 * 画布上的一张节点卡片：外框 + 主体 + 左入右出两个端口。memo：画布 200 个节点时只重渲染变了的那几个。
 * 只读查看时端口缩成与连线同色的小实心点（canvas.css .canvas-port--readonly）：不能连线，就不画成能拖的插口；
 * 端口不能不渲染——React Flow 按端口位置画连线，没有端口连线就画不出来。
 * 生成节点交给 GenerateNodeFrame（在那里订阅本节点的运行状态）；输入节点、便签不挂状态查询，
 * 输入节点空着又已连向生成节点时头部挂「未填」（A-9，便签不参与运行，不挂；上传中就是在填，也不挂）。
 */
export const CanvasNodeCard = memo(function CanvasNodeCard({ id, data, selected }: NodeProps<CanvasFlowNode>) {
  const { readonly } = useCanvasEditor();
  const { node } = data;
  const accepts = (ACCEPTS[node.type] ?? []).length > 0;
  const emits = node.type !== "note";
  const ready = isSourceReady(node);
  const ui = useCanvasUiStore();
  const uploading = useCanvasUi((s) => s.uploads[id]?.error === null);
  // 媒体类型未知的输出端不能起线：按下时在指针旁说为什么（正在上传的说等它传完）
  const explainNotReady = (event: MouseEvent) => {
    if (ready || readonly || event.button !== 0) return;
    const text = connectionHint("source_not_ready", { source: node.name, target: "", sourceUploading: uploading });
    ui.getState().showHint(text, { x: event.clientX, y: event.clientY });
  };
  const ports = (
    <>
      {accepts && (
        <Handle
          type="target"
          id={IN_HANDLE}
          position={Position.Left}
          isConnectable={!readonly}
          isConnectableStart={false}
          className={cx("canvas-port", readonly && "canvas-port--readonly")}
        />
      )}
      {emits && (
        <Handle
          type="source"
          id={OUT_HANDLE}
          position={Position.Right}
          isConnectable={!readonly}
          isConnectableStart={ready}
          isConnectableEnd={false}
          onMouseDown={explainNotReady}
          className={cx("canvas-port", readonly ? "canvas-port--readonly" : !ready && "canvas-port--off")}
        />
      )}
    </>
  );
  return isGenerateNode(node) ? (
    <GenerateNodeFrame id={id} node={node} selected={!!selected} readonly={readonly} ports={ports} />
  ) : (
    <NodeFrame
      type={node.type}
      name={node.name}
      selected={!!selected}
      readonly={readonly}
      badge={node.type === "note" || uploading ? undefined : <UnfilledBadge id={id} />}
      ports={ports}
    >
      <NodeBody id={id} node={node} />
    </NodeFrame>
  );
});
