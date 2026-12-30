import { useRef } from "react";
import type { RefObject } from "react";
import { ShieldCheck } from "lucide-react";
import { ForgeDialogBody, ForgeDialogContent, ForgeDialogHeader, ForgeDialogRoot } from "../../../shared/components/forge";
import { FeatureAccessPanel } from "./FeatureAccessPanel";

export interface UserFeatureAccessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  userName?: string;
  /** 菜单入口请传仍留在页面上的菜单触发按钮，而非会卸载的菜单项。 */
  returnFocusRef?: RefObject<HTMLElement | null>;
}
export function UserFeatureAccessDialog({ open, onOpenChange, userId, userName, returnFocusRef }: UserFeatureAccessDialogProps) {
  const origin = useRef<HTMLElement | null>(null);
  return <ForgeDialogRoot open={open} onOpenChange={onOpenChange}>
    <ForgeDialogContent size="lg" className="max-h-[85dvh]"
      onOpenAutoFocus={() => { origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
      onCloseAutoFocus={event => { const target = returnFocusRef?.current ?? origin.current; if (target?.isConnected) { event.preventDefault(); target.focus(); } }}>
      <ForgeDialogBody className="flex max-h-[85dvh] min-h-0 flex-col">
        <ForgeDialogHeader icon={<ShieldCheck size={20} strokeWidth={1.75} />} className="shrink-0 pr-8"
          title={<span className="break-words">{userName ? `${userName} 的功能权限` : "成员功能权限"}</span>}
          description="查看此成员已开通的功能。" />
        <div className="mt-6 min-h-0 overflow-y-auto forge-scroll-thin">{open && <FeatureAccessPanel key={userId} subjectType="user" subjectId={userId} />}</div>
      </ForgeDialogBody>
    </ForgeDialogContent>
  </ForgeDialogRoot>;
}
