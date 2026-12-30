import { useEffect, useState } from "react";
import { useBlocker } from "react-router-dom";
import { ConfirmDialog } from "../../../shared/components/forge";
import type { SaveState } from "../store/canvasDocStore";

/** 正在保存时拦下离开，先等这么久再弹提示：多数写入几百毫秒内就存好，存好即放行，提示不闪一下。 */
export const LEAVE_GUARD_DELAY_MS = 300;

function leaveCopy(
  save: SaveState,
  uploading: boolean,
  failedWhileOpen: boolean,
): { title: string; description: string } {
  if (failedWhileOpen) {
    const rest = uploading ? "其余文件还在上传，现在离开会中断；" : "";
    return {
      title: "有文件没传上",
      description: `刚才有文件没有上传成功。${rest}留下可以在节点上重新选择文件，离开则不再上传。`,
    };
  }
  if (uploading) {
    return {
      title: "还有文件在上传",
      description:
        save === "error"
          ? "现在离开，这次上传会中断，最后几处没存上的改动也会丢失。"
          : "传完、存好后会自动离开；现在离开，这次上传会中断。",
    };
  }
  return {
    title: "还有改动没存完",
    description:
      save === "error" ? "最后几处改动没存上，现在离开这些改动会丢失。" : "正在保存最后几处改动，存好后会自动离开。",
  };
}

interface Props {
  save: SaveState;
  uploading?: boolean;
  /** 上传失败了几次（只增不减）：提示开着时又有文件没传上，不再自动离开，改为说明并让用户选。 */
  uploadFailures?: number;
}

/**
 * 站内跳转时还有改动没存完、或还有文件在上传：先拦一下（spec §9.3「有未提交的写入时离开页面提示」）。
 * 正在保存 / 上传的，存好、传完那一刻自动放行（短时间内存好就不弹提示）；网络不稳 / 存不上 / 正在上传的马上说清楚
 * 离开会丢什么；提示开着时有文件没传上，不自动离开，说明后由用户选。刷新 / 关页面由 useLeaveGuard 交给浏览器问。
 */
export function LeaveGuardDialog({ save, uploading = false, uploadFailures = 0 }: Props) {
  const unsaved = save !== "saved" || uploading;
  // 只在「只是正在保存」时等一小会儿再弹；有文件在上传不会马上好，直接说
  const waitBeforeShowing = save === "saving" && !uploading;
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => unsaved && currentLocation.pathname !== nextLocation.pathname,
  );
  // 这一次被拦下的跳转（每次跳转的 location.key 都不同）是否已经等够、该把提示亮出来
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const blockedKey = blocker.state === "blocked" ? blocker.location.key : null;
  // 拦下那一刻已经失败过几次：之后再多出来的，就是提示开着时失败的
  const [failuresAtBlock, setFailuresAtBlock] = useState<{ key: string; count: number } | null>(null);
  if (blockedKey && failuresAtBlock?.key !== blockedKey) setFailuresAtBlock({ key: blockedKey, count: uploadFailures });
  const failedWhileOpen =
    blockedKey !== null && failuresAtBlock?.key === blockedKey && uploadFailures > failuresAtBlock.count;
  useEffect(() => {
    if (blocker.state === "blocked" && !unsaved && !failedWhileOpen) blocker.proceed();
  }, [blocker, unsaved, failedWhileOpen]);
  useEffect(() => {
    if (!blockedKey || !waitBeforeShowing) return;
    const timer = window.setTimeout(() => setRevealedKey(blockedKey), LEAVE_GUARD_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [blockedKey, waitBeforeShowing]);
  const copy = leaveCopy(save, uploading, failedWhileOpen);
  return (
    <ConfirmDialog
      open={blocker.state === "blocked" && (!waitBeforeShowing || failedWhileOpen || revealedKey === blockedKey)}
      onOpenChange={(open) => {
        if (!open && blocker.state === "blocked") blocker.reset();
      }}
      tone="warning"
      title={copy.title}
      description={copy.description}
      confirmLabel="仍然离开"
      confirmVariant="anvil"
      cancelLabel="留下"
      onConfirm={() => {
        if (blocker.state === "blocked") blocker.proceed();
      }}
    />
  );
}
