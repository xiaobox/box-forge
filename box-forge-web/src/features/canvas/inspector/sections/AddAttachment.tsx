import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { LibraryBig, Link2, Plus, Upload } from "lucide-react";
import { cx } from "../../../../shared/components/forge/utils";
import { Hint } from "../../components/Hint";
import { useCanvasActions } from "../../editor/CanvasActionsContext";
import { useCanvasUi, useCanvasUiStore } from "../../editor/CanvasEditorContext";
import { attachUploadKey } from "../../editor/canvasUiStore";
import { MENU_CONTENT_CLASS, MENU_ITEM_CLASS } from "../../home/menuStyles";
import { connectedImageChoices, placeConnectedOps, SLOT_MEDIA, type AttachRule } from "../../lib/attachRules";
import type { AttachSlot } from "../../lib/generateOps";
import { MEDIA_LABEL } from "../../lib/nodeRegistry";
import { useCanvasDocStore, useCanvasDocument } from "../../store/useCanvasDocument";

const TILE =
  "flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border-strong text-2xs text-fg-muted";

interface Props {
  nodeId: string;
  slot: AttachSlot;
  /** 这个位置叫什么：「参考图」「首帧」「要修改的视频」。 */
  label: string;
  rule: AttachRule;
}

/**
 * 首帧 / 尾帧空位「添加」菜单里的「已接入」一组（A-8）：把本节点已连入的图片放进这个位置（原位置变空，一步撤销）。
 * 菜单开着才挂载，所以这里按整份快照算也只在开菜单时跟着写入重渲染；没有可选的图片时整组不出现。
 */
function ConnectedItems({ nodeId, slot }: { nodeId: string; slot: AttachSlot }) {
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  const snapshot = useCanvasDocument((s) => s.snapshot);
  const choices = connectedImageChoices(snapshot, nodeId, slot);
  if (choices.length === 0) return null;
  const place = (edge: string) => {
    const result = placeConnectedOps(store.getState().snapshot, nodeId, edge, slot);
    if ("blocked" in result) ui.getState().showHint(result.blocked);
    else if (result.ops.length > 0) store.getState().commit(result.ops, { label: "放入素材" });
  };
  return (
    <>
      <DropdownMenu.Separator className="my-1 h-px bg-border" />
      <DropdownMenu.Group aria-label="已接入">
        {choices.map((choice) => (
          <DropdownMenu.Item key={choice.edge} className={cx(MENU_ITEM_CLASS, "text-fg")} onSelect={() => place(choice.edge)}>
            <Link2 size={14} strokeWidth={1.75} className="text-fg-muted" aria-hidden />
            {`已接入：${choice.name}`}
          </DropdownMenu.Item>
        ))}
      </DropdownMenu.Group>
    </>
  );
}

/** 位置上的「添加」：上传或从作品中选（首尾帧空位另有「已接入」）；上传中显示进度；不能加时置灰并说明原因。 */
export function AddAttachment({ nodeId, slot, label, rule }: Props) {
  const actions = useCanvasActions();
  const upload = useCanvasUi((s) => s.uploads[attachUploadKey(nodeId, slot)]);
  const media = SLOT_MEDIA[slot];
  if (upload && upload.error === null) {
    return (
      <div role="status" aria-label={`正在上传 ${upload.fileName}`} className={cx(TILE, "border-solid bg-surface-2")}>
        <span className="forge-dots text-ember-text" aria-hidden>
          <span />
          <span />
          <span />
        </span>
        上传中
      </div>
    );
  }
  if (rule.reason) {
    return (
      <Hint label={rule.reason}>
        <span
          tabIndex={0}
          className="inline-flex shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
        >
          <button type="button" disabled aria-label={`添加${label}`} className={cx(TILE, "cursor-not-allowed opacity-50")}>
            <Plus size={14} aria-hidden />
            添加
          </button>
        </span>
      </Hint>
    );
  }
  const target = { kind: "attach" as const, nodeId, slot, media, limit: rule.limit };
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`添加${label}`}
          className={cx(
            TILE,
            "transition-colors duration-instant hover:border-ember-500 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40",
          )}
        >
          <Plus size={14} aria-hidden />
          添加
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={MENU_CONTENT_CLASS}>
          <DropdownMenu.Item className={cx(MENU_ITEM_CLASS, "text-fg")} onSelect={() => actions.chooseUploadFile(target)}>
            <Upload size={14} strokeWidth={1.75} className="text-fg-muted" aria-hidden />
            上传{MEDIA_LABEL[media]}
          </DropdownMenu.Item>
          <DropdownMenu.Item className={cx(MENU_ITEM_CLASS, "text-fg")} onSelect={() => actions.openLibraryPicker(target)}>
            <LibraryBig size={14} strokeWidth={1.75} className="text-fg-muted" aria-hidden />
            从作品中选
          </DropdownMenu.Item>
          <ConnectedItems nodeId={nodeId} slot={slot} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** 这个位置上次上传失败的原因（再点「添加」重试）。 */
export function AttachError({ nodeId, slot }: { nodeId: string; slot: AttachSlot }) {
  const error = useCanvasUi((s) => s.uploads[attachUploadKey(nodeId, slot)]?.error ?? null);
  return error ? (
    <p role="alert" className="mt-1 text-2xs text-error">
      {error}
    </p>
  ) : null;
}
