import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, type ChangeEvent } from "react";
import { userMessage } from "../../../lib/userMessage";
import { readCachedCanvasModels } from "../hooks/useCanvasModels";
import { attachRule, slotOpen } from "../lib/attachRules";
import { isGenerateNode } from "../lib/generateNodes";
import { attachAssetOps } from "../lib/generateOps";
import { videoModelSwitch } from "../lib/textVideo";
import { mediaOfFile, unsupportedReason, UPLOAD_ACCEPT, UPLOAD_FAILED, uploadCanvasFile } from "../lib/upload";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import type { AttachTarget } from "./CanvasActionsContext";
import { useCanvasUiStore } from "./CanvasEditorContext";
import { attachUploadKey } from "./canvasUiStore";

const ONLY: Readonly<Record<AttachTarget["media"], string>> = { image: "这里只能放图片", video: "这里只能放视频" };
const NODE_GONE = "这个节点已经不在了，这件素材没有放进去，请重新添加";
const SLOT_GONE = "输入模式已经换了，这件素材没有放进去，请重新添加";

/**
 * 生成节点的本机附件（spec §6.3）：上传或从作品里选一件，放进指定位置（一步「添加附件」）。
 * 上传进行中 / 失败记在 uploads[attachUploadKey]，浮层的添加位据此显示；离开编辑页后才传完的不再写入。
 * 落下时再查一遍（选的过程中可能换了输入模式或模型）：位置还在不在——写入构造不查模式，放错位置会被服务端整批拒掉；
 * 上限按当时的模型重算（读浮层已取到的模型目录缓存，不另发请求），比点「添加」时小就按小的拦。
 */
export function useAttachUpload() {
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef<AttachTarget | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const attach = useCallback(
    (target: AttachTarget, assetId: string) => {
      const node = store.getState().snapshot.nodes[target.nodeId];
      if (!node || !isGenerateNode(node)) {
        ui.getState().showHint(NODE_GONE);
        return;
      }
      if (!slotOpen(node, target.slot)) {
        ui.getState().showHint(SLOT_GONE);
        return;
      }
      const { catalog, models } = readCachedCanvasModels(queryClient);
      const rule = attachRule(node, target.slot, catalog);
      if (rule.reason) {
        ui.getState().showHint(rule.reason);
        return;
      }
      const result = attachAssetOps(target.nodeId, node, target.slot, assetId, Math.min(target.limit, rule.limit));
      if ("blocked" in result) {
        ui.getState().showHint(result.blocked);
        return;
      }
      if (result.ops.length === 0) return;
      // 给文本生成节点加视频：当前模型不能看视频时顺手换成能看的，同一次写入（spec 2026-10-12 K-V7）
      const switched = target.media === "video" ? videoModelSwitch(target.nodeId, node, catalog, models) : null;
      const committed = store.getState().commit([...result.ops, ...(switched?.ops ?? [])], { label: "添加附件" });
      if (committed && switched) ui.getState().showHint(switched.hint);
      // 这个位置上次上传失败的原因已经过时（这次加上了），一并清掉；正在上传的不动
      const key = attachUploadKey(target.nodeId, target.slot);
      if (ui.getState().uploads[key]?.error) ui.getState().clearUpload(key);
    },
    [queryClient, store, ui],
  );

  const upload = useCallback(
    async (target: AttachTarget, file: File) => {
      const key = attachUploadKey(target.nodeId, target.slot);
      ui.getState().setUpload(key, { fileName: file.name, error: null });
      try {
        const assetId = await uploadCanvasFile(file, target.media, queryClient);
        if (!alive.current) return;
        ui.getState().clearUpload(key);
        attach(target, assetId);
      } catch (error) {
        if (!alive.current) return;
        const node = store.getState().snapshot.nodes[target.nodeId];
        if (!node || !isGenerateNode(node)) {
          ui.getState().clearUpload(key);
          ui.getState().showHint(NODE_GONE);
          return;
        }
        ui.getState().setUpload(key, { fileName: file.name, error: userMessage(error, UPLOAD_FAILED) });
      }
    },
    [attach, store, ui, queryClient],
  );

  const choose = useCallback((target: AttachTarget) => {
    const input = inputRef.current;
    if (!input) return;
    targetRef.current = target;
    input.accept = UPLOAD_ACCEPT[target.media];
    input.multiple = false;
    input.value = "";
    input.click();
  }, []);

  const onInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const [file] = [...(event.target.files ?? [])];
      const target = targetRef.current;
      targetRef.current = null;
      if (!target || !file) return;
      const media = mediaOfFile(file);
      if (!media) {
        ui.getState().showHint(unsupportedReason(file));
        return;
      }
      if (media !== target.media) {
        ui.getState().showHint(ONLY[target.media]);
        return;
      }
      void upload(target, file);
    },
    [upload, ui],
  );

  return { inputRef, onInputChange, choose, attach };
}
