import { Eye, Workflow } from "lucide-react";
import { useId } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthStore } from "../../features/auth/store";
import { Button } from "../components/forge";
import type { CanvasRef } from "../../lib/types";
import { adminCanvasNodePath, canvasNodePath } from "../generations/routes";
import { canvasUnavailableText } from "./canvasSource";

/**
 * 作品详情里的来源行（spec §5.5 / §8、第 3 批 C25；第 4 批 E8）：「来源 · 画布名 · 节点名」+ 打开按钮。
 * 归属人「在画布中打开」进编辑页；能只读查看的管理员「在画布中查看（只读）」直跳管理中心的只读页（不经过 /canvas）。
 * 管理员看别人的画布作品时按钮文字恒为「在画布中查看（只读）」，看不了（如归属人已停用）也只是置灰，不换成「打开」。
 * 打不开时按钮置灰并说明原因（不绕过权限）。点了先关详情（onOpen），再跳转并定位节点。
 */
export function CanvasSourceRow({ source, onOpen }: { source: CanvasRef; onOpen?: () => void }) {
  const navigate = useNavigate();
  const viewerIsAdmin = useAuthStore((s) => s.user?.canvas_admin === true);
  const readonly = source.readonly_openable === true;
  const viewLabel = readonly || (viewerIsAdmin && !source.is_own);
  const reason = canvasUnavailableText(source.unavailable_reason, viewerIsAdmin);
  const reasonId = useId();
  return (
    <div data-canvas-source-row className="mt-4 shrink-0 space-y-2">
      <div className="flex items-baseline gap-2 text-xs">
        <span className="shrink-0 text-fg-subtle">来源</span>
        <span className="min-w-0 truncate text-fg" title={`${source.canvas_title} · ${source.node_name}`}>
          {source.canvas_title} · {source.node_name}
        </span>
      </div>
      <Button
        variant="anvil"
        size="md"
        className="w-full justify-center"
        disabled={!source.openable && !readonly}
        aria-describedby={reason ? reasonId : undefined}
        onClick={() => {
          onOpen?.();
          navigate(
            readonly
              ? adminCanvasNodePath(source.canvas_id, source.node_id)
              : canvasNodePath(source.canvas_id, source.node_id),
          );
        }}
        iconLeft={viewLabel ? <Eye size={15} strokeWidth={1.75} /> : <Workflow size={15} strokeWidth={1.75} />}
      >
        {viewLabel ? "在画布中查看（只读）" : "在画布中打开"}
      </Button>
      {reason && (
        <p id={reasonId} className="text-2xs text-fg-subtle">
          {reason}
        </p>
      )}
    </div>
  );
}
