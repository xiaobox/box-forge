import { useCanvasEditor } from "../../editor/CanvasEditorContext";
import { useCanvasModels } from "../../hooks/useCanvasModels";
import { attachRule } from "../../lib/attachRules";
import type { GenerateNode } from "../../lib/generateNodes";
import { unboundEdgeIds } from "../../lib/upstream";
import { useCanvasDocument } from "../../store/useCanvasDocument";
import { ImageStrip } from "./ImageStrip";
import { SingleSlotField } from "./SingleSlotField";
import { UnboundEdges } from "./UnboundEdges";
import { UpstreamTexts } from "./UpstreamTexts";
import { VideoSlots } from "./VideoSlots";

/** 浮层第一段「上游与附件」：上游文字 + 图片 / 视频位置 + 没接到位置的连线。 */
export function UpstreamSection({ nodeId, node, readonly }: { nodeId: string; node: GenerateNode; readonly: boolean }) {
  const { templateEdit = false } = useCanvasEditor();
  const { catalog } = useCanvasModels();
  const hasTexts = useCanvasDocument((s) => node.data.text_order.some((edgeId) => s.snapshot.edges[edgeId]?.target === nodeId));
  const hasUnbound = useCanvasDocument((s) => unboundEdgeIds(s.snapshot, nodeId).length > 0);
  const imageRule = node.type === "gen_text" || node.type === "gen_image" ? attachRule(node, "images", catalog) : null;
  // 图片节点这一栏总在（置灰时悬停说明原因）；文本节点只在能看图或已经接了图片时出现（文本节点接图是少数情况）
  const showImages =
    node.type === "gen_image" ||
    (node.type === "gen_text" && imageRule !== null && (imageRule.limit > 0 || node.data.images.length > 0));
  // 文本节点的「视频」栏：已经接了视频，或这个人有能看视频的文本模型时出现（spec 2026-10-12 §6.3）
  const textVideo = node.type === "gen_text" ? (node.data.ref_video ?? null) : null;
  const showVideo = node.type === "gen_text" && (textVideo !== null || (catalog?.text.some((m) => m.video) ?? false));
  if (!hasTexts && !hasUnbound && !showImages && !showVideo && node.type !== "gen_video") {
    return (
      <p className="text-xs leading-relaxed text-fg-subtle">还没有连入内容。从其他节点右侧的圆点拖一条线到这张卡片上。</p>
    );
  }
  return (
    <div className="space-y-3">
      <UpstreamTexts nodeId={nodeId} node={node} readonly={readonly} />
      {showImages && imageRule && (node.type === "gen_text" || node.type === "gen_image") && (
        <ImageStrip
          nodeId={nodeId}
          slot="images"
          refs={node.data.images}
          title={node.type === "gen_text" ? "图片" : "参考图"}
          rule={imageRule}
          readonly={readonly}
        />
      )}
      {showVideo && node.type === "gen_text" && (
        <SingleSlotField
          nodeId={nodeId}
          slot="ref_video"
          title="视频"
          badge="视频"
          label="视频"
          value={textVideo}
          readonly={readonly}
          locked={readonly || templateEdit}
          rule={attachRule(node, "ref_video", catalog)}
        />
      )}
      {node.type === "gen_video" && <VideoSlots nodeId={nodeId} node={node} readonly={readonly} catalog={catalog} />}
      <UnboundEdges nodeId={nodeId} readonly={readonly} />
    </div>
  );
}
