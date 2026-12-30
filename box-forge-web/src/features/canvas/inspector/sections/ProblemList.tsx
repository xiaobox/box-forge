import { CircleAlert } from "lucide-react";
import { useCallback } from "react";
import { cx } from "../../../../shared/components/forge/utils";
import { useFocusNode } from "../../hooks/useFocusNode";
import { locateProblem, problemLocation } from "../../lib/problemFocus";
import { problemText } from "../../lib/problemText";
import type { CanvasProblem } from "../../types";

const ROW = "flex w-full items-start gap-1.5 rounded-sm px-1 py-0.5 text-left text-xs text-fg";

/**
 * 生成前要处理的问题（spec §7.9）：点一条定位——本节点的字段在浮层里聚焦；上游的问题（node_id 是上游节点）
 * 在画布上选中并定位那个节点；没接到位置的连线定位到上游区里那一行。没有地方可定位的（节点已不在）只列出说明。
 */
export function ProblemList({ nodeId, problems }: { nodeId: string; problems: CanvasProblem[] }) {
  const focusNode = useFocusNode();
  // 定位到别的节点时焦点跟进它的浮层（这里的按钮随本浮层收起，焦点不能掉到页面上）
  const focusInto = useCallback((id: string) => focusNode(id, { focus: true }), [focusNode]);
  return (
    <ul aria-label="生成前要处理的问题" className="forge-scroll-thin max-h-32 space-y-0.5 overflow-y-auto">
      {problems.map((problem, index) => {
        const content = (
          <>
            <CircleAlert size={13} className="mt-0.5 shrink-0 text-warning" aria-hidden />
            <span>{problemText(problem)}</span>
          </>
        );
        return (
          <li key={`${problem.node_id}:${problem.field}:${problem.code}:${index}`}>
            {problemLocation(problem, nodeId) ? (
              <button
                type="button"
                onClick={() => locateProblem(problem, nodeId, focusInto)}
                className={cx(ROW, "transition-colors duration-instant hover:bg-surface-2")}
              >
                {content}
              </button>
            ) : (
              <p className={ROW}>{content}</p>
            )}
            {problem.detail && (
              <details className="pl-6 text-2xs text-fg-subtle">
                <summary className="cursor-pointer">详情</summary>
                <p className="mt-0.5 break-words">{problem.detail}</p>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}
