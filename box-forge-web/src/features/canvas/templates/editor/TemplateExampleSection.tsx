import { RotateCcw, X } from "lucide-react";
import { useId } from "react";
import { Button } from "../../../../shared/components/forge";
import { useCanvasEditor } from "../../editor/CanvasEditorContext";
import { useAssetPreview } from "../../nodes/assetPreviewsContext";
import { MediaPreview } from "../../nodes/MediaPreview";
import { useTemplateEdit } from "./templateEditContext";

/** 生成节点浮层末尾「示例结果」（模版编辑器，D41 / D42）：只能移除或恢复，不能换新的（E7）。 */
export function TemplateExampleSection({ nodeId }: { nodeId: string }) {
  const edit = useTemplateEdit();
  // 只读 = 保存进行中锁着
  const { readonly } = useCanvasEditor();
  const example = edit?.examples[nodeId];
  const preview = useAssetPreview(example?.asset_id ?? null);
  const headingId = useId();
  if (!edit || !example) return null;
  const removed = edit.removed.has(nodeId);
  return (
    <section aria-labelledby={headingId} className="border-t border-border pt-4">
      <h3 id={headingId} className="text-xs font-medium text-fg-subtle">
        示例结果
      </h3>
      <div className="mt-2 space-y-2">
        {removed ? (
          <p className="text-xs text-fg-muted">保存时会移除这个节点的示例结果。</p>
        ) : (
          <MediaPreview preview={preview} media={example.media} capped />
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={readonly}
          iconLeft={removed ? <RotateCcw size={14} /> : <X size={14} />}
          onClick={() => edit.toggleExample(nodeId)}
        >
          {removed ? "恢复示例" : "移除示例"}
        </Button>
        <p className="text-2xs leading-relaxed text-fg-subtle">改了设置后，示例可能和新设置对不上，可以移除。</p>
      </div>
    </section>
  );
}
