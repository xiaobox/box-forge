import { createContext, useContext } from "react";
import type { CanvasTemplateExample } from "../../types";

/** 模版编辑器里的示例结果（D41）：移除不是文档写入，不进撤销栈，保存前随时可恢复。 */
export interface TemplateEditValue {
  examples: Readonly<Record<string, CanvasTemplateExample>>;
  removed: ReadonlySet<string>;
  toggleExample: (nodeId: string) => void;
}

export const TemplateEditContext = createContext<TemplateEditValue | null>(null);

export function useTemplateEdit(): TemplateEditValue | null {
  return useContext(TemplateEditContext);
}
