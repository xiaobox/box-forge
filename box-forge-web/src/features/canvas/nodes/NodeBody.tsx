import type { GenerateNode } from "../lib/generateNodes";
import type { CanvasNode } from "../types";
import { AssetBody } from "./bodies/AssetBody";
import { DropdownBody } from "./bodies/DropdownBody";
import { TextBody } from "./bodies/TextBody";

/**
 * 输入节点与便签的卡片主体：以素材 / 文字本身为主体，不堆标签（spec §9.3 / §9.7）。
 * 生成节点的主体在 GenerateNodeFrame 里（要用本节点的运行状态）。
 */
export function NodeBody({ id, node }: { id: string; node: Exclude<CanvasNode, GenerateNode> }) {
  switch (node.type) {
    case "text":
      return <TextBody text={node.data.text} placeholder="还没有写文字" />;
    case "note":
      return <TextBody text={node.data.text} placeholder="写点说明，不参与运行" muted />;
    case "dropdown":
      return <DropdownBody id={id} name={node.name} data={node.data} />;
    case "upload":
      return <AssetBody nodeId={id} assetId={node.data.asset_id} media={node.data.media} empty="还没有选择文件" />;
    case "library":
      return <AssetBody nodeId={id} assetId={node.data.asset_id} media={node.data.media} empty="还没有选择作品" />;
  }
}
