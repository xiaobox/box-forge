import { ArrowLeftRight } from "lucide-react";
import { IconButton } from "../../../../shared/components/forge";
import { useCanvasEditor } from "../../editor/CanvasEditorContext";
import { attachRule, PLACE_LABEL } from "../../lib/attachRules";
import { swapFirstLastOps } from "../../lib/generateOps";
import { effectiveVideoMode, findVideoSeries } from "../../lib/modelCatalog";
import { useCanvasDocStore } from "../../store/useCanvasDocument";
import type { CanvasModelCatalog, CanvasNodeOf, CanvasOp, Ref } from "../../types";
import { ImageStrip } from "./ImageStrip";
import { OverflowList } from "./OverflowList";
import { SingleSlotField, type SingleSlot } from "./SingleSlotField";

/** 缩略图左上角的角标（要放得进 64 宽的缩略图，长名字只在标题与读屏里出现）。 */
const BADGE: Readonly<Record<SingleSlot, string>> = { first: "首帧", last: "尾帧", ref_video: "视频", edit_video: "视频" };

interface Props {
  nodeId: string;
  node: CanvasNodeOf<"gen_video">;
  readonly: boolean;
  catalog: CanvasModelCatalog | undefined;
}

/** 视频节点按输入模式显示位置（spec §6.3 / PRD §6.2）；放不下的素材在最后。 */
export function VideoSlots({ nodeId, node, readonly, catalog }: Props) {
  const { templateEdit = false } = useCanvasEditor();
  const locked = readonly || templateEdit;
  const store = useCanvasDocStore();
  const data = node.data;
  const series = catalog && data.family_id ? findVideoSeries(catalog, data.family_id) : undefined;
  const entry = series ? effectiveVideoMode(series, data) : null;
  const commit = (ops: CanvasOp[], label: string) => {
    if (ops.length > 0) store.getState().commit(ops, { label });
  };
  const swap = () => {
    const current = store.getState().snapshot.nodes[nodeId];
    if (current?.type === "gen_video") commit(swapFirstLastOps(nodeId, current.data), "首尾互换");
  };
  const single = (slot: SingleSlot, title: string, value: Ref | null) => (
    <SingleSlotField
      nodeId={nodeId}
      slot={slot}
      title={title}
      badge={BADGE[slot]}
      label={PLACE_LABEL[slot]}
      value={value}
      readonly={readonly}
      locked={locked}
      rule={attachRule(node, slot, catalog)}
    />
  );
  return (
    <div className="space-y-3">
      {data.mode === "t2v" && <p className="text-xs text-fg-subtle">文生视频只用文字描述，不需要图片或视频。</p>}
      {(data.mode === "first" || data.mode === "first_last") && (
        <div className="flex items-start gap-3">
          {single("first", "首帧", data.first)}
          {data.mode === "first_last" && (
            <>
              <IconButton size="sm" label="首尾互换" disabled={readonly || !data.first || !data.last} onClick={swap} className="mt-9">
                <ArrowLeftRight size={14} />
              </IconButton>
              {single("last", entry?.tail_required ? "尾帧" : "尾帧（可选）", data.last)}
            </>
          )}
        </div>
      )}
      {data.mode === "reference" && (
        <>
          <ImageStrip nodeId={nodeId} slot="refs" refs={data.refs} title="参考图" rule={attachRule(node, "refs", catalog)} readonly={readonly} />
          {single("ref_video", "参考视频", data.ref_video)}
        </>
      )}
      {data.mode === "edit" && single("edit_video", "要修改的视频", data.edit_video)}
      {data.overflow.length > 0 && <OverflowList nodeId={nodeId} node={node} catalog={catalog} readonly={readonly} />}
    </div>
  );
}
