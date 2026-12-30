import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { TriangleAlert } from "lucide-react";
import { Button } from "../../../../shared/components/forge";
import { cx } from "../../../../shared/components/forge/utils";
import { Hint } from "../../components/Hint";
import { useCanvasUiStore } from "../../editor/CanvasEditorContext";
import { useRemoveRef } from "../../hooks/useRemoveRef";
import { useRefMedia } from "../../hooks/useSourceValue";
import { MENU_CONTENT_CLASS, MENU_ITEM_CLASS } from "../../home/menuStyles";
import { MEDIA_GONE, MEDIA_PENDING, placeOptions, refListKeys, type PlaceSlot } from "../../lib/attachRules";
import { placeOverflowOps } from "../../lib/generateOps";
import { useAssetPreview } from "../../nodes/assetPreviewsContext";
import { useCanvasDocStore } from "../../store/useCanvasDocument";
import type { CanvasModelCatalog, CanvasNodeOf, Ref } from "../../types";
import { RefTile } from "./RefTile";

interface TileProps {
  nodeId: string;
  node: CanvasNodeOf<"gen_video">;
  catalog: CanvasModelCatalog | undefined;
  value: Ref;
  index: number;
  readonly: boolean;
}

function OverflowTile({ nodeId, node, catalog, value, index, readonly }: TileProps) {
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  const remove = useRemoveRef(nodeId, "overflow");
  const media = useRefMedia(value);
  const preview = useAssetPreview("asset" in value ? value.asset : null);
  const { options, reason: placeReason } = placeOptions(node, media, catalog);
  // 本机附件的媒体要等素材预览：没取到时说正在读取，取到了却不可用时说只能移除，不说成「没有能放的位置」
  const reason =
    media === null && "asset" in value
      ? preview === undefined
        ? MEDIA_PENDING
        : preview.available
          ? placeReason
          : MEDIA_GONE
      : placeReason;
  const label = `素材${index + 1}`;
  const place = (slot: PlaceSlot) => {
    const current = store.getState().snapshot.nodes[nodeId];
    if (current?.type !== "gen_video") return;
    const result = placeOverflowOps(nodeId, current.data, index, slot);
    if ("blocked" in result) ui.getState().showHint(result.blocked);
    else if (result.ops.length > 0) store.getState().commit(result.ops, { label: "放入素材" });
  };
  const trigger = (
    <Button
      type="button"
      variant="anvil"
      size="sm"
      aria-label={`放入${label}`}
      disabled={options.length === 0}
      className="mt-1 w-16 justify-center"
    >
      放入
    </Button>
  );
  return (
    <div className="shrink-0">
      <RefTile value={value} label={label} readonly={readonly} onRemove={() => remove(index, value)} />
      {!readonly &&
        (options.length === 0 ? (
          <Hint label={reason}>
            <span tabIndex={0} className="inline-flex rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40">
              {trigger}
            </span>
          </Hint>
        ) : (
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="start" sideOffset={4} className={MENU_CONTENT_CLASS}>
                {options.map((option) => (
                  <DropdownMenu.Item key={option.slot} className={cx(MENU_ITEM_CLASS, "text-fg")} onSelect={() => place(option.slot)}>
                    {`放进${option.label}`}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        ))}
    </div>
  );
}

interface Props {
  nodeId: string;
  node: CanvasNodeOf<"gen_video">;
  catalog: CanvasModelCatalog | undefined;
  readonly: boolean;
}

/** 放不下的素材（spec §6.3）：有内容时不能运行；逐件移除 / 断开，或放进当前模式里收它的空位。 */
export function OverflowList({ nodeId, node, catalog, readonly }: Props) {
  const keys = refListKeys(node.data.overflow);
  return (
    <div data-inspector-field="overflow" className="rounded-md border border-warning/40 bg-warning/10 p-2">
      <p className="flex items-center gap-1.5 text-xs text-fg">
        <TriangleAlert size={13} className="shrink-0 text-warning" aria-hidden />
        这些素材当前放不下，处理后才能生成
      </p>
      <div className="forge-scroll-thin mt-2 flex gap-2 overflow-x-auto pb-1">
        {node.data.overflow.map((value, index) => (
          <OverflowTile key={keys[index]} nodeId={nodeId} node={node} catalog={catalog} value={value} index={index} readonly={readonly} />
        ))}
      </div>
    </div>
  );
}
