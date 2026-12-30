import { useBlocker } from "react-router-dom";
import { ConfirmDialog } from "../../../../shared/components/forge";
import { useCanvasShortcuts } from "../../editor/useCanvasShortcuts";
import { useLeaveGuard } from "../../hooks/useLeaveGuard";

/** 撤销 / 重做 / 删除选中等快捷键（保存进行中不挂：画布锁着）。 */
function CanvasShortcuts() {
  useCanvasShortcuts();
  return null;
}

/**
 * 模版编辑器的快捷键与离开提示（spec §9）：有未保存的修改时，站内跳转先问一句，刷新 / 关页面交给浏览器问（useLeaveGuard）。
 * 编辑页的 LeaveGuardDialog 讲的是「正在保存」，这里的修改本来就没保存，单独一句话。
 */
export function TemplateLeaveGuard({ dirty, shortcuts, saving = false }: { dirty: boolean; shortcuts: boolean; saving?: boolean }) {
  useLeaveGuard(dirty);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  return (
    <>
      {shortcuts && <CanvasShortcuts />}
      <ConfirmDialog
        open={blocker.state === "blocked"}
        onOpenChange={(open) => {
          if (!open && blocker.state === "blocked") blocker.reset();
        }}
        tone="warning"
        title="有未保存的修改"
        description={saving ? "模版还在保存，离开可能丢失这次修改。可以等保存完成后再离开。" : "离开后，这次在编辑器里的修改不会保存，线上的模版保持原样。"}
        confirmLabel={saving ? "仍然离开" : "放弃修改并离开"}
        confirmVariant="anvil"
        cancelLabel="留下"
        onConfirm={() => {
          if (blocker.state === "blocked") blocker.proceed();
        }}
      />
    </>
  );
}
