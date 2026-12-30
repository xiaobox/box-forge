import { ReactFlowProvider } from "@xyflow/react";
import { useMemo, useState } from "react";
import type { StoreApi } from "zustand";
import { CanvasActionsContext, type CanvasActions } from "../editor/CanvasActionsContext";
import { CanvasAssetPreview } from "../editor/CanvasAssetPreview";
import type { CanvasUiState } from "../editor/canvasUiStore";
import { FlowCanvas } from "../editor/FlowCanvas";
import { PreviewNotice } from "../editor/PreviewNotice";
import { NodeInspector } from "../inspector/NodeInspector";
import { KeepMediaAtLowZoomContext } from "../nodes/mediaPreviewZoomContext";
import { createCanvasDocStore } from "../store/canvasDocStore";
import type { CanvasTemplateDetail } from "../types";
import { TemplateCanvasProviders } from "./TemplateCanvasProviders";
import { templatePreviewDoc, templatePreviewState } from "./templatePreview";
import type { TemplateAssetPreviews } from "./useTemplates";

/** 预览只看：不会选文件、不会开作品选择弹窗（只读浮层也要有这层上下文）。 */
const NO_ACTIONS: CanvasActions = { chooseUploadFile: () => undefined, openLibraryPicker: () => undefined };
const noDrop = () => undefined;
/** 只读画布不会提交写入；万一有，直接拒掉，不发请求。 */
const rejectWrites = () => Promise.reject(new Error("模版预览只能看"));

interface Props {
  detail: CanvasTemplateDetail;
  /** 示例预览连同它自己的「取没取到」与重签（不沿用编辑页的）。 */
  assets: TemplateAssetPreviews;
  /** 选中、浮层、完整预览的开合：弹窗要在 Esc 时先关浮层，所以由弹窗建好传进来。 */
  ui: StoreApi<CanvasUiState>;
}

/**
 * 模版预览里的只读画布（spec §6.3，C49）：复用编辑器的画布层（卡片、连线、就近浮层只读形态、完整预览），
 * 文档来自模版详情、不连事件流；运行状态按示例构造（静态注入，不发 /state）；素材预览用模版示例预览（没取到时顶部说明 + 重试）；
 * 完整预览与文本全文走模版接口（外部来源，只看）；不挂工具栏、运行栏、多选操作条；不记视角。
 * 手势、缩放控件、左下角手势提示与编辑页一致。父层按模版 id + 版本给 key：模版刚更新过时整份重建。
 */
export function TemplateCanvasView({ detail, assets, ui }: Props) {
  const doc = useMemo(() => templatePreviewDoc(detail), [detail]);
  const [store] = useState(() => createCanvasDocStore(doc, { postOps: rejectWrites, fetchDoc: async () => doc }));
  const state = useMemo(() => templatePreviewState(detail), [detail]);
  const editor = useMemo(() => ({ canvasId: doc.id, readonly: true, maxNodes: doc.max_nodes }), [doc]);
  return (
    <TemplateCanvasProviders templateId={detail.id} store={store} state={state} editor={editor} ui={ui} assets={assets}>
      <CanvasActionsContext.Provider value={NO_ACTIONS}>
        <KeepMediaAtLowZoomContext.Provider value={true}>
          <ReactFlowProvider>
            <div className="absolute inset-0">
              <FlowCanvas onDropNode={noDrop} persistViewport={false} fitToMeasured />
              <NodeInspector />
              <CanvasAssetPreview />
              <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex flex-col items-center px-4">
                <PreviewNotice />
              </div>
            </div>
          </ReactFlowProvider>
        </KeepMediaAtLowZoomContext.Provider>
      </CanvasActionsContext.Provider>
    </TemplateCanvasProviders>
  );
}
