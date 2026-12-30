import { findErrorMeta } from "../../../data/errorLabels";
import { getParamLabel, PARAM_META } from "../../../data/paramLabels";
import type { CanvasProblem } from "../types";
import { problemFallback } from "./problemCopy";

const RUN_FAILED = "生成失败，请重试";
const CJK = /[\u3400-\u9fff]/;
/** 与后端 app/canvas/run_errors.py::EXECUTOR_ERRORS 一一对应（执行器自己的失败）。 */
const EXECUTOR_ERROR_TEXT: Record<string, string> = {
  account_unavailable: "账号不可用",
  submit_failed: "提交失败，请重试",
  job_enqueue_failed: "提交失败，请重试",
  generation_failed: RUN_FAILED,
};

/**
 * 问题清单里的一条给用户看的话：参数不合法时说出控件中文名，其余用后端给的中文（缺时用问题码的兜底）。
 * 没有中文名的参数不把键名露给用户，用后端的通用说法。
 */
export function problemText(problem: CanvasProblem): string {
  if (problem.code === "param_invalid" && problem.field.startsWith("params.")) {
    const key = problem.field.slice("params.".length);
    if (Object.hasOwn(PARAM_META, key)) return `「${getParamLabel(key)}」当前模型不支持这个取值，请重新选择`;
  }
  return problem.message || problemFallback(problem.code) || "还有一处设置需要调整";
}

/**
 * 节点运行失败的一句话（/state 的 error、node_run 事件的 error）：code 可能是问题码（执行器提交前发现的），
 * 也可能是生成服务的错误码（content_filtered、upstream_unavailable、job_enqueue_failed…）。
 */
export function nodeErrorText(error: { code: string; message: string } | null): string {
  if (!error) return RUN_FAILED;
  // 画布问题码：说明是后端画布自己写的中文
  const fallback = problemFallback(error.code);
  if (fallback !== undefined) return CJK.test(error.message) ? error.message : fallback;
  // 执行器自有码：固定中文（message 可能是生成原文，不显示）
  if (Object.hasOwn(EXECUTOR_ERROR_TEXT, error.code)) return EXECUTOR_ERROR_TEXT[error.code];
  // 其余是生成服务的错误码：与生成页失败卡同一张表，原文（哪怕含中文，可能夹内部信息）只用来识别具体原因
  return findErrorMeta(error.code, error.message)?.title ?? RUN_FAILED;
}
