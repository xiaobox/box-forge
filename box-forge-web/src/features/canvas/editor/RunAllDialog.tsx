import { CircleAlert, Play } from "lucide-react";
import {
  Button,
  ForgeDialogBody,
  ForgeDialogContent,
  ForgeDialogFooter,
  ForgeDialogHeader,
  ForgeDialogRoot,
  Tag,
} from "../../../shared/components/forge";
import type { RunAll } from "../hooks/useRunAll";
import { problemText } from "../lib/problemText";
import { callsSummary } from "../lib/runAll";
import type { CanvasProblem } from "../types";
import { RunAllDetails } from "./RunAllDetails";

interface Props {
  runAll: RunAll;
  /** 问题说明前面的节点名（按 subject，没有就按 node_id）。 */
  nodeName: (nodeId: string) => string | null;
  onLocate: (problem: CanvasProblem) => void;
  /** 点明细里的节点名：关弹窗并定位到这个节点。 */
  onLocateNode: (nodeId: string) => void;
  /** 弹窗收起后焦点放哪（弹窗不是由触发器打开的，Radix 不会自己还焦点）。 */
  onCloseAutoFocus: (event: Event) => void;
}

/** 运行全部的确认弹窗（spec §7.3 / §7.2、第 3 批 C23）：调用次数确认，或还不能运行时的问题清单。 */
export function RunAllDialog({ runAll, nodeName, onLocate, onLocateNode, onCloseAutoFocus }: Props) {
  const { phase, preview, stale, error } = runAll;
  const open = phase === "confirm" || phase === "problems" || phase === "starting";
  if (!preview) return null;
  const problems = phase === "problems";
  const summary = callsSummary(preview.counts, preview.reuse);
  const label = (p: CanvasProblem) => {
    const id = p.subject || p.node_id;
    const name = id ? nodeName(id) : null;
    return name ? `「${name}」${problemText(p)}` : problemText(p);
  };
  return (
    <ForgeDialogRoot open={open} onOpenChange={(next) => !next && runAll.close()}>
      <ForgeDialogContent size="md" onCloseAutoFocus={onCloseAutoFocus}>
        <ForgeDialogBody className="space-y-4">
          <ForgeDialogHeader
            icon={problems ? <CircleAlert size={18} /> : <Play size={18} />}
            title={problems ? "还不能运行全部" : "运行全部"}
            description={problems ? "先处理下面这些问题，点一条直接定位到节点" : "按连线顺序生成全部节点：上游出了结果，下游才开始"}
          />
          {stale && !problems && <Tag variant="warning">设置有变化，调用次数已经更新，请再确认一次</Tag>}
          {problems ? (
            <ul aria-label="还要处理的问题" className="forge-scroll-thin max-h-64 space-y-1 overflow-y-auto">
              {preview.problems.map((p, i) => (
                <li key={`${p.subject ?? ""}:${p.node_id}:${p.field}:${p.code}:${i}`}>
                  <button
                    type="button"
                    onClick={() => onLocate(p)}
                    className="flex w-full items-start gap-1.5 rounded-sm px-1 py-1 text-left text-sm text-fg transition-colors duration-instant hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
                  >
                    <CircleAlert size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden />
                    <span>{label(p)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div>
              <div className="space-y-1">
                <p className="text-base font-medium tabular-nums text-fg">{summary.calls}</p>
                {summary.reuse && <p className="text-sm tabular-nums text-fg-muted">{summary.reuse}</p>}
              </div>
              <RunAllDetails decisions={preview.decisions ?? []} nodeName={nodeName} onLocate={onLocateNode} />
              <ul className="mt-3 space-y-1 text-xs text-fg-subtle">
                <li>名额满时会排队，空出名额自动开始</li>
                <li>运行中可以离开页面，随时在顶栏停止；已经交给模型的会照常完成</li>
              </ul>
            </div>
          )}
          {error && <Tag variant="error">{error}</Tag>}
          <ForgeDialogFooter>
            <Button variant="anvil" onClick={runAll.close} disabled={phase === "starting"}>
              {problems ? "关闭" : "取消"}
            </Button>
            {problems ? (
              <Button variant="anvil" onClick={() => preview.problems[0] && onLocate(preview.problems[0])}>
                去修改
              </Button>
            ) : (
              <Button variant="forge" loading={phase === "starting"} onClick={runAll.confirm}>
                开始运行
              </Button>
            )}
          </ForgeDialogFooter>
        </ForgeDialogBody>
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
