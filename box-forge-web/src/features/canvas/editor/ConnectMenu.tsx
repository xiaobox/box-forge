import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { getBezierPath, Position, useInternalNode, useStore, useStoreApi, ViewportPortal } from "@xyflow/react";
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { cx } from "../../../shared/components/forge/utils";
import { MENU_CONTENT_CLASS, MENU_FIT_CLASS, MENU_ITEM_CLASS } from "../home/menuStyles";
import { compatibleNewNodeTypes, newNodeDataFor, outputMedia } from "../lib/connectionRules";
import { MENU_COLLISION_PADDING, MENU_SIDE_OFFSET, pointMenuAlign } from "../lib/menuPlacement";
import { MEDIA_LABEL, NODE_SPECS } from "../lib/nodeRegistry";
import { useCanvasDocument } from "../store/useCanvasDocument";
import { useCanvasUi, useCanvasUiStore } from "./CanvasEditorContext";
import type { ConnectMenuState } from "./canvasUiStore";
import { useNodeCreation } from "./useNodeCreation";

/** 新卡片的输入端大致对准松手的位置（卡片头部下方一点）。 */
const PORT_OFFSET_Y = 56;

/**
 * 拖线松手在空白处：在指针处列出能直接连上的节点类型，选中即在落点新建并连线（一次写入、一步撤销，spec §9.3）。
 * Esc、点别处、平移或缩放画布时关掉，画布不变。定位规则见 lib/menuPlacement。
 */
export function ConnectMenu() {
  const menu = useCanvasUi((s) => s.connectMenu);
  // 关掉后留着最后一份内容，让菜单播完 180ms 的收起动画再卸下
  const [shown, setShown] = useState(menu);
  if (menu && menu !== shown) setShown(menu);
  if (!shown) return null;
  // 每次打开都是新的一份：锚点位置变了，从头定位
  return (
    <ConnectMenuPopup
      key={`${shown.sourceId}:${shown.screen.x}:${shown.screen.y}`}
      menu={shown}
      open={menu === shown}
    />
  );
}

function ConnectMenuPopup({ menu, open }: { menu: ConnectMenuState; open: boolean }) {
  const ui = useCanvasUiStore();
  // 只订阅起点节点：新建的节点还没有别的连线，能不能连只看起点与新节点的类型，画布别处的改动不用重算
  const source = useCanvasDocument((s) => s.snapshot.nodes[menu.sourceId]);
  const addNode = useNodeCreation();
  const flowStore = useStoreApi();
  const boundary = useStore((s) => s.domNode);
  const labelId = useId();

  // 菜单钉在屏幕位置上：画布一动（平移、缩放、看全图、小地图拖动），落点就对不上了，直接关掉
  useEffect(() => {
    if (!open) return;
    return flowStore.subscribe((state, prev) => {
      if (state.transform !== prev.transform) ui.getState().closeConnectMenu();
    });
  }, [flowStore, open, ui]);

  if (!source) return null;
  const types = compatibleNewNodeTypes({ nodes: { [menu.sourceId]: source }, edges: {} }, menu.sourceId);
  const media = outputMedia(source);
  const title = `从「${source.name}」连出`;
  const align = pointMenuAlign(menu.screen.x, boundary?.getBoundingClientRect().right ?? window.innerWidth);
  return (
    <DropdownMenu.Root
      open={open}
      modal={false}
      onOpenChange={(next) => {
        if (!next) ui.getState().closeConnectMenu();
      }}
    >
      {/* 没有能新建的节点时不画：虚线表示「这里会接上一个新节点」 */}
      {open && types.length > 0 && <PendingConnection sourceId={menu.sourceId} to={menu.flow} />}
      {/* 锚点：松手处一个看不见的点。放进 body，免得祖先的 transform 让 fixed 定位偏掉 */}
      {createPortal(
        <DropdownMenu.Trigger asChild>
          <span
            aria-hidden
            tabIndex={-1}
            className="pointer-events-none fixed h-0 w-0"
            style={{ left: menu.screen.x, top: menu.screen.y }}
          />
        </DropdownMenu.Trigger>,
        document.body,
      )}
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={MENU_SIDE_OFFSET}
          collisionBoundary={boundary}
          collisionPadding={MENU_COLLISION_PADDING}
          aria-labelledby={labelId}
          // 锚点不能聚焦：关掉后不把焦点还给它
          onCloseAutoFocus={(event) => event.preventDefault()}
          className={cx(MENU_CONTENT_CLASS, MENU_FIT_CLASS, "w-52")}
        >
          <DropdownMenu.Label
            id={labelId}
            title={title}
            className="truncate px-2.5 pb-1 pt-1.5 text-2xs font-medium text-fg-subtle"
          >
            {title}
          </DropdownMenu.Label>
          {types.length === 0 ? (
            <p className="px-2.5 pb-2 pt-1 text-xs leading-relaxed text-fg-muted">
              {media ? `没有能接收${MEDIA_LABEL[media]}的节点` : "这个节点现在不能连出"}
            </p>
          ) : (
            types.map((type) => {
              const spec = NODE_SPECS[type];
              const Icon = spec.icon;
              return (
                <DropdownMenu.Item
                  key={type}
                  className={cx(MENU_ITEM_CLASS, "text-fg")}
                  onSelect={() => {
                    addNode(type, {
                      at: { x: Math.round(menu.flow.x), y: Math.round(menu.flow.y - PORT_OFFSET_Y) },
                      connectFrom: menu.sourceId,
                      data: newNodeDataFor(type, media),
                    });
                    ui.getState().closeConnectMenu();
                  }}
                >
                  <Icon size={14} strokeWidth={1.75} className="text-fg-muted" aria-hidden />
                  {spec.label}
                </DropdownMenu.Item>
              );
            })
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * 菜单开着时，从起点的输出端到松手处留一根 ember 虚线，末端画一个输入端：告诉用户新节点会从这里接上。
 * 画在画布坐标里（随视角缩放），菜单一关就收起。
 */
function PendingConnection({ sourceId, to }: { sourceId: string; to: { x: number; y: number } }) {
  const node = useInternalNode(sourceId);
  const handle = node?.internals.handleBounds?.source?.[0];
  if (!node || !handle) return null;
  const { x, y } = node.internals.positionAbsolute;
  const [path] = getBezierPath({
    sourceX: x + handle.x + handle.width,
    sourceY: y + handle.y + handle.height / 2,
    sourcePosition: Position.Right,
    targetX: to.x,
    targetY: to.y,
    targetPosition: Position.Left,
  });
  return (
    <ViewportPortal>
      <svg aria-hidden data-pending-connection className="pointer-events-none absolute left-0 top-0 overflow-visible">
        <path d={path} className="react-flow__connection-path" />
        <circle cx={to.x} cy={to.y} r={5} className="canvas-pending-port" />
      </svg>
    </ViewportPortal>
  );
}
