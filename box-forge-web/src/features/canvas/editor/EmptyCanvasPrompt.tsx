import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useStore, useStoreApi } from "@xyflow/react";
import { LayoutTemplate, Plus, Workflow } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../../../shared/components/forge";
import { ADD_NODE_PANEL_HEIGHT, addPanelPlacement, MENU_SIDE_OFFSET } from "../lib/menuPlacement";
import { useCanvasDocument } from "../store/useCanvasDocument";
import type { NodeType } from "../types";
import { AddNodePanel } from "./AddNodePanel";
import { addAndFocusInspector } from "./canvasUiStore";
import { useCanvasEditor, useCanvasUiStore } from "./CanvasEditorContext";

type Placement = ReturnType<typeof addPanelPlacement>;

/**
 * 空白画布的入口（spec §9.3：有节点的画布——哪怕只有便签——不显示），居中放在画布里。
 * 只在空白时挂载：加了节点就整块卸下，撤销回空白时面板不会带着上次的开合状态回来。
 * 旁边的「应用模版」打开模版选择器（第 4 批，选择器挂在编辑区，不随空白引导卸下）。
 */
export function EmptyCanvasPrompt({ onAdd, onApplyTemplate }: PromptProps) {
  const empty = useCanvasDocument((s) => Object.keys(s.snapshot.nodes).length === 0);
  return empty ? <PromptContent onAdd={onAdd} onApplyTemplate={onApplyTemplate} /> : null;
}

interface PromptProps {
  onAdd: (type: NodeType) => void;
  onApplyTemplate?: () => void;
}

function PromptContent({ onAdd, onApplyTemplate }: PromptProps) {
  const { readonly } = useCanvasEditor();
  const ui = useCanvasUiStore();
  const flowStore = useStoreApi();
  const boundary = useStore((s) => s.domNode);
  const promptRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLParagraphElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement>({ side: "bottom", sideOffset: MENU_SIDE_OFFSET });

  // 打开的那一刻按可用空间定位置（lib/menuPlacement：优先向下，向上不盖引导，两边都不够就错开、不盖标题）
  const onOpenChange = (next: boolean) => {
    const canvas = flowStore.getState().domNode?.getBoundingClientRect();
    const prompt = promptRef.current?.getBoundingClientRect();
    const title = titleRef.current?.getBoundingClientRect();
    const button = buttonRef.current?.getBoundingClientRect();
    if (next && canvas && prompt && title && button) {
      setPlacement(
        addPanelPlacement(
          {
            canvasTop: canvas.top,
            canvasBottom: canvas.bottom,
            promptTop: prompt.top,
            titleBottom: title.bottom,
            buttonTop: button.top,
            buttonBottom: button.bottom,
          },
          ADD_NODE_PANEL_HEIGHT,
        ),
      );
    }
    setOpen(next);
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center px-4">
      <div
        ref={promptRef}
        data-empty-prompt
        className="pointer-events-auto flex max-w-xs flex-col items-center text-center animate-in fade-in-0 zoom-in-95"
      >
        <span
          aria-hidden
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface text-ember-text shadow-elev-1"
        >
          <Workflow size={20} strokeWidth={1.75} />
        </span>
        {readonly ? (
          <p className="mt-4 text-sm text-fg-muted">这张画布还是空的</p>
        ) : (
          <>
            <p ref={titleRef} data-empty-prompt-title className="mt-4 font-display text-lg font-semibold text-fg">
              从一个节点开始
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
              从左侧点选或拖入节点，再从节点右侧的圆点拖到另一个节点，把它们连起来；松在空白处可以直接新建并连上。
            </p>
            <div className="mt-5 flex items-center gap-3">
              <DropdownMenu.Root modal={false} open={open} onOpenChange={onOpenChange}>
                <DropdownMenu.Trigger asChild>
                  <Button ref={buttonRef} variant="forge" iconLeft={<Plus size={16} />}>
                    添加节点
                  </Button>
                </DropdownMenu.Trigger>
                <AddNodePanel
                  side={placement.side}
                  sideOffset={placement.sideOffset}
                  boundary={boundary}
                  onAdd={(type) => {
                    setOpen(false);
                    // 新建后引导整块卸下，菜单的触发按钮也跟着没了：鼠标、键盘都把焦点交进新节点的浮层，免得落到页面上
                    addAndFocusInspector(ui, () => onAdd(type));
                  }}
                />
              </DropdownMenu.Root>
              {onApplyTemplate && (
                <Button variant="anvil" iconLeft={<LayoutTemplate size={16} strokeWidth={1.75} />} onClick={onApplyTemplate}>
                  应用模版
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
