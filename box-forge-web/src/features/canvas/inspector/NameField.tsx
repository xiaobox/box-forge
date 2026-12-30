import { useState } from "react";
import { NODE_NAME_MAX, nameProblem } from "../lib/nodeNames";
import { renameNodeOps } from "../lib/opBuilders";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import { DraftField } from "./DraftField";

/**
 * 浮层头部的节点名称：看起来是标题，点了就能改；1–30 字、去首尾空格，不合格当场说明、不写入（spec §3.2），
 * 输入框留着刚打的内容。
 * 调用方以 key={name} 挂载：名称被别处改了（撤销、另一页签）时清掉上一次的错误提示。
 */
export function NameField({ nodeId, name, readonly }: { nodeId: string; name: string; readonly: boolean }) {
  const store = useCanvasDocStore();
  const [problem, setProblem] = useState<string | null>(null);
  if (readonly) {
    return (
      <h2 className="min-w-0 flex-1 truncate px-1.5 text-sm font-medium text-fg" title={name}>
        {name}
      </h2>
    );
  }
  return (
    <div className="min-w-0 flex-1">
      <DraftField
        bare
        aria-label="节点名称"
        // 键盘打开浮层、正文里没有可编辑项时焦点落在这里（NodeInspector）
        data-inspector-name
        aria-invalid={problem ? true : undefined}
        title={name}
        value={name}
        onCommit={(raw) => {
          const next = nameProblem(raw, NODE_NAME_MAX);
          setProblem(next);
          // 不合格：输入框留着刚打的内容配原因（不是原名配一句报错），接着改或 Esc 回到原名
          if (next !== null) return false;
          if (raw.trim() !== name) store.getState().commit(renameNodeOps(nodeId, raw), { label: "重命名" });
        }}
        onDiscard={() => setProblem(null)}
        className="h-8 w-full min-w-0 truncate rounded-md border border-transparent bg-transparent px-1.5 text-sm font-medium text-fg outline-none transition-[background-color,border-color,box-shadow] duration-instant hover:bg-surface-2 focus:border-ember-500/60 focus:bg-surface-2 focus:ring-2 focus:ring-ember-500/20"
      />
      {problem && <p className="px-1.5 pt-0.5 text-2xs text-error">{problem}</p>}
    </div>
  );
}
