import { Maximize2 } from "lucide-react";
import type { ReactNode } from "react";
import { IconButton } from "../../../shared/components/forge";
import { useCanvasUiStore } from "../editor/CanvasEditorContext";

interface Props {
  assetId: string;
  /** 弹层里能左右翻的同一批结果（含它自己）；不传只看这一件。 */
  siblings?: readonly string[];
  /** 这件素材所在的节点：详情里「在画布上修改」回到它。 */
  nodeId: string;
  children: ReactNode;
}

/**
 * 素材预览外面套一层完整预览入口：悬停（或键盘聚焦）出现右上角「放大预览」，双击预览区也打开（CanvasAssetPreview）。
 * 卡片里的预览保持轻量（静音悬停播放、文字截断），声音、进度条、全文都在弹层里。按钮带 nodrag：按下不拖动卡片。
 */
export function PreviewZoom({ assetId, siblings, nodeId, children }: Props) {
  const ui = useCanvasUiStore();
  const open = () => ui.getState().openAssetPreview(assetId, siblings, nodeId);
  return (
    <div data-preview-zoom className="group/zoom relative" onDoubleClick={open}>
      {children}
      <IconButton
        variant="anvil"
        size="sm"
        label="放大预览"
        onClick={open}
        className="nodrag nokey absolute right-1.5 top-1.5 opacity-0 transition-opacity duration-instant focus-visible:opacity-100 group-hover/zoom:opacity-100"
      >
        <Maximize2 size={13} strokeWidth={2} aria-hidden />
      </IconButton>
    </div>
  );
}
