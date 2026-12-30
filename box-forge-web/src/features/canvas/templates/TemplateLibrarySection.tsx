import { useRef, useState, type Ref, type RefObject } from "react";
import { ConfirmDialog } from "../../../shared/components/forge";
import { userMessage } from "../../../lib/userMessage";
import type { CanvasTemplateListItem } from "../types";
import { RenameTemplateDialog } from "./RenameTemplateDialog";
import { TemplateBrowser } from "./TemplateBrowser";
import { TemplateCardMenu } from "./TemplateCardMenu";
import { isNotFound, useDeleteTemplate } from "./useTemplates";

const HEADING_ID = "canvas-templates-heading";

interface Props {
  /** 首页按 #templates 滚到这里。 */
  sectionRef?: Ref<HTMLElement>;
  scrollRoot?: RefObject<HTMLElement | null>;
  onOpen: (item: CanvasTemplateListItem) => void;
}

/**
 * 首页「模版库」区（spec §8.1，画布 spec §9.2 预留位）：在「最近画布」下方；侧栏「模版库」跳到这里（#templates）。
 * 能维护的卡片（自己的模版；系统管理员看系统模版，按 can_maintain）有「⋯」：重命名、删除（二次确认，PRD §8.3 原文）、打开源画布。
 * 管理员对范围内他人个人模版 can_maintain 也为真（管理中心口径），但这里不挂「⋯」：PRD §5.1 管理员不在个人模版库里代改他人模版，要维护走管理中心。
 * 示例只读，任何人都没有「⋯」（spec 2026-10-07）。
 */
export function TemplateLibrarySection({ sectionRef, scrollRoot, onOpen }: Props) {
  const [renaming, setRenaming] = useState<CanvasTemplateListItem | null>(null);
  // 关上时 renaming 已清空，焦点要送回的卡片另记
  const renamedId = useRef<string | undefined>(undefined);
  // 打开与目标分开记：收起动画里标题仍是这张模版的名字，不闪成「」
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState<CanvasTemplateListItem | null>(null);
  const remove = useDeleteTemplate();
  const heading = useRef<HTMLHeadingElement>(null);
  /** 各卡片的「⋯」（按模版 id；卡片卸下时摘掉）。 */
  const menuTriggers = useRef(new Map<string, HTMLButtonElement>());
  const triggerRef = (id: string) => (el: HTMLButtonElement | null) => {
    if (el) menuTriggers.current.set(id, el);
    else menuTriggers.current.delete(id);
  };
  /** 弹窗关上：焦点回到这张卡片的「⋯」；卡片已经拿掉（删了）就落到「模版库」标题，不掉回页面开头。 */
  const focusBack = (event: Event, id: string | undefined) => {
    const target = (id && menuTriggers.current.get(id)) || heading.current;
    if (!target) return;
    event.preventDefault();
    target.focus();
  };
  return (
    <section ref={sectionRef} id="templates" aria-labelledby={HEADING_ID} className="mt-12 scroll-mt-8">
      <TemplateBrowser
        heading={
          <h2 ref={heading} id={HEADING_ID} tabIndex={-1} className="text-sm font-medium text-fg-muted outline-none">
            模版库
          </h2>
        }
        scrollRoot={scrollRoot}
        onOpen={onOpen}
        menuFor={(item) =>
          !item.is_example && item.can_maintain && (item.is_mine || item.is_system) ? (
            <TemplateCardMenu
              item={item}
              triggerRef={triggerRef(item.id)}
              onRename={(target) => {
                renamedId.current = target.id;
                setRenaming(target);
              }}
              onDelete={(target) => {
                remove.reset();
                setDeleting(target);
                setDeleteOpen(true);
              }}
            />
          ) : null
        }
      />
      <RenameTemplateDialog
        item={renaming}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
        onCloseAutoFocus={(event) => focusBack(event, renamedId.current)}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          setDeleteOpen(open);
          if (!open) remove.reset();
        }}
        onCloseAutoFocus={(event) => focusBack(event, deleting?.id)}
        title={`确定删除「${deleting?.title ?? ""}」吗？`}
        description="删除后这个模版不再用于新建画布，已经用它创建的画布不受影响。"
        confirmLabel="删除模版"
        isPending={remove.isPending}
        errorMessage={remove.isError ? userMessage(remove.error, "没有删除成功，请稍后再试") : undefined}
        onConfirm={() => {
          if (!deleting) return;
          const close = () => setDeleteOpen(false);
          remove.mutate(deleting.id, {
            onSuccess: close,
            // 已被别人删掉：卡片同样拿掉（useDeleteTemplate），弹窗跟着关，与删除成功一样
            onError: (error) => {
              if (isNotFound(error)) close();
            },
          });
        }}
      />
    </section>
  );
}
