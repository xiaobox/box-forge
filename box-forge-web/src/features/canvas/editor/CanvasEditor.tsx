import { ReactFlowProvider } from "@xyflow/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLeaveGuard } from "../hooks/useLeaveGuard";
import { AssetPreviewsProvider } from "../nodes/AssetPreviewsProvider";
import { useCanvasDocStore, useCanvasDocument } from "../store/useCanvasDocument";
import type { CanvasDoc } from "../types";
import { CanvasEditorContext, CanvasUiContext, useCanvasUi } from "./CanvasEditorContext";
import { CanvasNotice } from "./CanvasNotice";
import { CanvasTopBar } from "./CanvasTopBar";
import { createCanvasUiStore } from "./canvasUiStore";
import { EditorSurface } from "./EditorSurface";
import { onFilesDrop, onFilesOver } from "./fileDragGuard";
import { LeaveGuardDialog } from "./LeaveGuardDialog";
import { PreviewNotice } from "./PreviewNotice";
import { ReadonlyBanner } from "./ReadonlyBanner";
import { useCanvasShortcuts } from "./useCanvasShortcuts";

function EditorGuards() {
  const save = useCanvasDocument((s) => s.save);
  const uploading = useCanvasUi((s) => Object.values(s.uploads).some((upload) => upload.error === null));
  const uploadFailures = useCanvasUi((s) => s.uploadFailures);
  useLeaveGuard(save !== "saved" || uploading);
  useCanvasShortcuts();
  return <LeaveGuardDialog save={save} uploading={uploading} uploadFailures={uploadFailures} />;
}

/**
 * 编辑页主体。画布内容来自 CanvasDocProvider 的 store；名称、项目、只读等元信息来自 doc。
 * header：给了就替换「只读横幅 + 顶栏」（管理员只读页，第 4 批 C55）；不给与原来一样。
 */
export function CanvasEditor({ doc, header }: { doc: CanvasDoc; header?: ReactNode }) {
  const [ui] = useState(createCanvasUiStore);
  const store = useCanvasDocStore();
  // 选中只认文档里还在的节点 / 连线：别处删了、撤销了「添加」、整份重读之后，旧 id 不留在选中里
  useEffect(
    () =>
      store.subscribe((state, prev) => {
        if (state.snapshot !== prev.snapshot) ui.getState().pruneSelection(state.snapshot);
      }),
    [store, ui],
  );
  const editor = useMemo(
    () => ({ canvasId: doc.id, readonly: doc.readonly, maxNodes: doc.max_nodes }),
    [doc.id, doc.readonly, doc.max_nodes],
  );
  return (
    <CanvasEditorContext.Provider value={editor}>
      <CanvasUiContext.Provider value={ui}>
        <AssetPreviewsProvider canvasId={doc.id}>
          {/* 顶栏的运行区要定位节点（点问题清单的一条）：React Flow 的上下文包住顶栏与画布 */}
          <ReactFlowProvider>
            <div className="flex h-full min-h-0 flex-1 flex-col" onDragOver={onFilesOver} onDrop={onFilesDrop}>
              {header ?? (
                <>
                  {doc.readonly && <ReadonlyBanner owner={doc.owner.name} />}
                  <CanvasTopBar doc={doc} />
                </>
              )}
              <div className="relative min-h-0 flex-1 overflow-hidden">
                <EditorSurface />
                {/* 画布顶部居中的说明：没存上 / 被拒在上，素材预览没取到在下，上下叠放不互相遮挡 */}
                <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex flex-col items-center gap-2 px-4">
                  {!doc.readonly && <CanvasNotice />}
                  <PreviewNotice />
                </div>
              </div>
            </div>
          </ReactFlowProvider>
          {!doc.readonly && <EditorGuards />}
        </AssetPreviewsProvider>
      </CanvasUiContext.Provider>
    </CanvasEditorContext.Provider>
  );
}
