import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePrefetchCanvasModels } from "../hooks/useCanvasModels";
import { NodeInspector } from "../inspector/NodeInspector";
import { LibraryPickerDialog } from "../library/LibraryPickerDialog";
import { libraryTabOf } from "../library/libraryTabs";
import { TemplatePickerDialog } from "../templates/TemplatePickerDialog";
import { useCanvasDocStore, useCanvasDocument } from "../store/useCanvasDocument";
import type { CanvasLibraryItem, Media, NodeType } from "../types";
import { CanvasActionsContext, type CanvasActions, type LibraryTarget } from "./CanvasActionsContext";
import { CanvasAssetPreview } from "./CanvasAssetPreview";
import { CanvasHint } from "./CanvasHint";
import { useCanvasEditor } from "./CanvasEditorContext";
import { CanvasToolbar } from "./CanvasToolbar";
import { ConnectMenu } from "./ConnectMenu";
import { EmptyCanvasPrompt } from "./EmptyCanvasPrompt";
import { FlowCanvas } from "./FlowCanvas";
import { FocusNodeFromUrl } from "./FocusNodeFromUrl";
import { SelectionBar } from "./SelectionBar";
import { useAttachUpload } from "./useAttachUpload";
import { useNodeCreation } from "./useNodeCreation";
import { useUploadNode } from "./useUploadNode";

/**
 * 画布区：React Flow + 左侧工具栏 + 空白引导 + 就近浮层 + 连线菜单 + 指针旁提示 + 上传与资源库入口。必须放在 ReactFlowProvider 里。
 * 上传 / 资源库先选素材再建节点：取消什么也不建（spec §9.4 / PRD §6.2）。
 */
export function EditorSurface() {
  const { readonly, templateEdit = false } = useCanvasEditor();
  // 模版编辑器：不能上传、不能从作品里选（E7），也不能应用模版；只读查看同样都关
  const assetsLocked = readonly || templateEdit;
  const store = useCanvasDocStore();
  usePrefetchCanvasModels(!readonly);
  const addNode = useNodeCreation();
  const { inputRef, onInputChange, choose, createFrom } = useUploadNode();
  const {
    choose: chooseAttachFile,
    attach: attachAsset,
    inputRef: attachInputRef,
    onInputChange: onAttachInputChange,
  } = useAttachUpload();
  const surface = useRef<HTMLDivElement>(null);

  // 在浮层、工具栏上捏合或 ⌘ / Ctrl + 滚轮：浏览器会整页缩放。画布本身由 React Flow 接管缩放，这里只拦浏览器默认行为
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) event.preventDefault();
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);
  const [picker, setPicker] = useState<LibraryTarget | null>(null);
  const [pickingTemplate, setPickingTemplate] = useState(false);

  const onAdd = useCallback(
    (type: NodeType, at?: { x: number; y: number }) => {
      if (type === "upload") {
        if (!assetsLocked) choose({ kind: "create", at });
      } else if (type === "library") {
        if (!assetsLocked) setPicker({ kind: "create", at });
      } else void addNode(type, { at });
    },
    [addNode, choose, assetsLocked],
  );

  const actions = useMemo<CanvasActions>(
    () => ({
      chooseUploadFile: (target) => (target.kind === "attach" ? chooseAttachFile(target) : choose(target)),
      openLibraryPicker: setPicker,
    }),
    [chooseAttachFile, choose],
  );

  // 换作品时：节点已有连线只能换同类（换类型会让已有连线接不上，服务端也会拒），并标出当前用的那件
  const replacing = useCanvasDocument((s) => {
    if (picker?.kind !== "replace") return null;
    const node = s.snapshot.nodes[picker.nodeId];
    return node?.type === "library" ? node : null;
  });
  const hasOutgoing = useCanvasDocument(
    (s) => picker?.kind === "replace" && Object.values(s.snapshot.edges).some((edge) => edge.source === picker.nodeId),
  );
  // 给生成节点选附件：只开放这个位置收的那一类
  const lockedMedia: Media | null =
    picker?.kind === "attach" ? picker.media : replacing && hasOutgoing ? replacing.data.media : null;

  const onPick = (item: CanvasLibraryItem) => {
    if (!picker) return;
    if (picker.kind === "attach") {
      if (item.media === picker.media) attachAsset(picker, item.asset_id);
      return;
    }
    const data = { asset_id: item.asset_id, media: item.media, from_kind: item.from_kind };
    if (picker.kind === "create") {
      void addNode("library", { at: picker.at, data });
      return;
    }
    if (!store.getState().snapshot.nodes[picker.nodeId]) return;
    store.getState().commit([{ op: "set", path: ["nodes", picker.nodeId, "data"], value: data }], { label: "更换作品" });
  };

  return (
    <CanvasActionsContext.Provider value={actions}>
      <div ref={surface} className="absolute inset-0">
        {/* 工具栏排在画布之前：Tab 顺序是 顶栏 → 工具栏 → 画布 → 浮层；它靠 z-10 盖在画布（z-0 的层叠上下文）之上，与文档顺序无关 */}
        {!readonly && <CanvasToolbar onAdd={onAdd} />}
        <FlowCanvas
          onDropNode={onAdd}
          onDropFiles={assetsLocked ? undefined : createFrom}
          persistViewport={!templateEdit}
          fitToMeasured={templateEdit}
        />
        <EmptyCanvasPrompt onAdd={onAdd} onApplyTemplate={assetsLocked ? undefined : () => setPickingTemplate(true)} />
        {/* 地址带 ?node=（通知 / 在途跳回画布）：视角放好后定位到那个节点；只读查看也定位（能看、不能改） */}
        <FocusNodeFromUrl />
        {/* 浮层与 FlowCanvas 并列、不在 React Flow 的画布层里：在浮层上的操作不会被当成画布上的点击 / 松手 */}
        <NodeInspector />
        {/* 选中 2 个以上节点时底部居中的「已选 N 个 · 删除 · 取消选择」；只读查看能框选、不能删 */}
        {!readonly && <SelectionBar />}
        {!readonly && <ConnectMenu />}
        {/* 说明来自编辑动作（连线被拦、节点到上限、文件类型不对）；只读查看只会有 ?node= 指向的节点已不在这一句（FocusNodeFromUrl） */}
        <CanvasHint />
        {/* 完整预览（作品详情弹层）：只读查看也能开 */}
        <CanvasAssetPreview />
        {!assetsLocked && (
          <>
            <input ref={inputRef} type="file" hidden onChange={onInputChange} aria-hidden tabIndex={-1} />
            <input ref={attachInputRef} type="file" hidden onChange={onAttachInputChange} aria-hidden tabIndex={-1} />
            <LibraryPickerDialog
              open={picker !== null}
              onOpenChange={(open) => {
                if (!open) setPicker(null);
              }}
              lockedMedia={lockedMedia}
              lockedNote={picker?.kind === "attach" ? null : undefined}
              currentAssetId={replacing?.data.asset_id ?? null}
              initialTab={
                picker?.kind === "attach"
                  ? picker.media
                  : replacing
                    ? libraryTabOf(replacing.data.media, replacing.data.from_kind)
                    : null
              }
              onPick={onPick}
            />
            <TemplatePickerDialog open={pickingTemplate} onOpenChange={setPickingTemplate} />
          </>
        )}
      </div>
    </CanvasActionsContext.Provider>
  );
}
