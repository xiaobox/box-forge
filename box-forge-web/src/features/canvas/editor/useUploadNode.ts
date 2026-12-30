import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, type ChangeEvent } from "react";
import { userMessage } from "../../../lib/userMessage";
import { dropLayout } from "../lib/dropLayout";
import { NODE_SPECS } from "../lib/nodeRegistry";
import { rejectionMessage } from "../lib/rejectionMessages";
import {
  mediaOfFile,
  unsupportedReason,
  UPLOAD_ACCEPT,
  UPLOAD_FAILED,
  uploadCanvasFile,
  type UploadMedia,
} from "../lib/upload";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import type { NodeUploadTarget } from "./CanvasActionsContext";
import { useCanvasUiStore } from "./CanvasEditorContext";
import { useNodesCreation } from "./useNodeCreation";

/** 不支持的文件：说第一个的原因；一次挡掉好几个时补一句还有几个没加入。 */
function skippedHint(rejected: readonly File[]): string {
  const [first] = rejected;
  const reason = unsupportedReason(first);
  return rejected.length > 1 ? `${reason}（另有 ${rejected.length - 1} 个文件也没有加入）` : reason;
}

/**
 * 上传节点：先选文件再建节点（取消什么也不建）；格式不在上传白名单里的建节点前就挡掉并说明；
 * 一次加入多个文件是一次写入（一步撤销），按卡片宽度横排；卡片显示上传中 / 失败原因；传完一步「上传文件」写入素材。
 * 用一个隐藏的文件输入框承接工具栏、浮层「选择 / 替换文件」两种入口；拖到画布上的文件直接走新建。
 * 离开编辑页后才传完的不再写入（离开提示已说「这次上传会中断」）。
 */
export function useUploadNode() {
  const queryClient = useQueryClient();
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  const addNodes = useNodesCreation();
  const inputRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef<NodeUploadTarget | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const run = useCallback(
    async (nodeId: string, file: File, media: UploadMedia) => {
      ui.getState().setUpload(nodeId, { fileName: file.name, error: null });
      try {
        const assetId = await uploadCanvasFile(file, media, queryClient);
        if (!alive.current) return;
        ui.getState().clearUpload(nodeId);
        const node = store.getState().snapshot.nodes[nodeId];
        // 传的过程中节点被删了（或撤销了「添加」）：素材不再写进来
        if (node?.type !== "upload") return;
        const label = node.data.asset_id ? "替换文件" : "上传文件";
        const base = ["nodes", nodeId, "data"];
        // 类型已定（上传节点只能换同类）只改素材；还没定类型的连类型一起记下
        const op =
          node.data.media === media
            ? { op: "set" as const, path: [...base, "asset_id"], value: assetId }
            : { op: "set" as const, path: base, value: { asset_id: assetId, media } };
        store.getState().commit([op], { label });
      } catch (error) {
        if (!alive.current) return;
        // 节点已经不在了（删掉了）：不留失败记录
        if (!store.getState().snapshot.nodes[nodeId]) {
          ui.getState().clearUpload(nodeId);
          return;
        }
        ui.getState().setUpload(nodeId, { fileName: file.name, error: userMessage(error, UPLOAD_FAILED) });
      }
    },
    [store, ui, queryClient],
  );

  const createFrom = useCallback(
    (files: readonly File[], at?: { x: number; y: number }) => {
      const accepted: Array<{ file: File; media: UploadMedia }> = [];
      const rejected: File[] = [];
      for (const file of files) {
        const media = mediaOfFile(file);
        if (media) accepted.push({ file, media });
        else rejected.push(file);
      }
      if (rejected.length > 0) ui.getState().showHint(skippedHint(rejected));
      if (accepted.length === 0) return;
      const medias = accepted.map(({ media }) => media);
      const layout = dropLayout(medias, { x: 0, y: 0 }, NODE_SPECS.upload.width);
      const ids = addNodes(
        "upload",
        medias.map((media) => ({ asset_id: null, media })),
        {
          at,
          offsets: layout,
          label: accepted.length > 1 ? `添加 ${accepted.length} 个上传` : "添加上传",
        },
      );
      ids.forEach((id, index) => void run(id, accepted[index].file, accepted[index].media));
    },
    [addNodes, run, ui],
  );

  const choose = useCallback((target: NodeUploadTarget) => {
    const input = inputRef.current;
    if (!input) return;
    targetRef.current = target;
    input.accept = target.kind === "replace" && target.media ? UPLOAD_ACCEPT[target.media] : UPLOAD_ACCEPT.any;
    input.multiple = target.kind === "create";
    input.value = "";
    input.click();
  }, []);

  const onInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = [...(event.target.files ?? [])];
      const target = targetRef.current;
      targetRef.current = null;
      if (!target || files.length === 0) return;
      if (target.kind === "create") {
        createFrom(files, target.at);
        return;
      }
      const [file] = files;
      const media = mediaOfFile(file);
      if (!media) {
        ui.getState().showHint(unsupportedReason(file));
        return;
      }
      if (target.media && media !== target.media) {
        ui.getState().showHint(rejectionMessage("media_locked"));
        return;
      }
      void run(target.nodeId, file, media);
    },
    [createFrom, run, ui],
  );

  return { inputRef, onInputChange, choose, createFrom };
}
