import { createContext, useContext } from "react";
import type { AttachSlot } from "../lib/generateOps";
import type { UploadMedia } from "../lib/upload";

/** 上传节点的文件选择；replace 的 media 为空：这个上传节点还没定类型（三类都收，传完一并记下类型）。 */
export type NodeUploadTarget =
  | { kind: "create"; at?: { x: number; y: number } }
  | { kind: "replace"; nodeId: string; media: UploadMedia | null };
/** 给生成节点加一件本机附件（spec §6.3）：limit = 这个位置最多几件（浮层按模型能力算好）。 */
export interface AttachTarget {
  kind: "attach";
  nodeId: string;
  slot: AttachSlot;
  media: "image" | "video";
  limit: number;
}
export type UploadTarget = NodeUploadTarget | AttachTarget;
export type LibraryTarget =
  | { kind: "create"; at?: { x: number; y: number } }
  | { kind: "replace"; nodeId: string }
  | AttachTarget;

/** 浮层与卡片调起的编辑页动作：选文件上传、打开作品选择弹窗（都由编辑区统一承接）。 */
export interface CanvasActions {
  chooseUploadFile: (target: UploadTarget) => void;
  openLibraryPicker: (target: LibraryTarget) => void;
}

export const CanvasActionsContext = createContext<CanvasActions | null>(null);

export function useCanvasActions(): CanvasActions {
  const actions = useContext(CanvasActionsContext);
  if (!actions) throw new Error("useCanvasActions must be used inside EditorSurface");
  return actions;
}
