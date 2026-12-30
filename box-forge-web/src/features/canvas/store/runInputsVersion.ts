import { createContext } from "react";

/** 「影响生成结果的确认版本」计数器（C22 / A-M-13①）：不进文档 store，由 CanvasDocProvider 维护。 */
export interface RunInputsVersion {
  get(): number;
  bump(): void;
  subscribe(listener: () => void): () => void;
}

export function createRunInputsVersion(): RunInputsVersion {
  let version = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => version,
    bump() {
      version += 1;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** 没有 CanvasDocProvider 的局部渲染为 null：判断依据退回已确认的 seq。 */
export const RunInputsVersionContext = createContext<RunInputsVersion | null>(null);
