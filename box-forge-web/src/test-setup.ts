import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

const storage = (() => {
  let values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => {
      values = new Map();
    },
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
})();

Object.defineProperty(window, "localStorage", {
  value: storage,
  configurable: true,
});
Object.defineProperty(globalThis, "localStorage", {
  value: storage,
  configurable: true,
});

// jsdom 没有原生 ResizeObserver(useScrollHint / Library 等用)。给一个 noop 桩。
if (typeof globalThis.ResizeObserver === "undefined") {
  class NoopResizeObserver {
    observe(): void {
      /* no-op */
    }
    unobserve(): void {
      /* no-op */
    }
    disconnect(): void {
      /* no-op */
    }
  }
  Object.defineProperty(globalThis, "ResizeObserver", {
    value: NoopResizeObserver,
    configurable: true,
  });
}

// Radix Select 在 pointer 交互中会探测 Pointer Capture；jsdom 目前不实现。
if (!HTMLElement.prototype.hasPointerCapture) {
  HTMLElement.prototype.hasPointerCapture = () => false;
}
if (!HTMLElement.prototype.setPointerCapture) {
  HTMLElement.prototype.setPointerCapture = () => undefined;
}
if (!HTMLElement.prototype.releasePointerCapture) {
  HTMLElement.prototype.releasePointerCapture = () => undefined;
}

// Radix FocusScope 卸下时用 setTimeout(0) 派发 autoFocusOnUnmount。cleanup 后等一个宏任务让它在 jsdom 还在时跑掉，
// 否则文件最后一条用例留下的定时器可能晚于环境拆卸，报 dispatchEvent 的参数不是 Event。
// 用例中途失败、假定时器没来得及换回时 setTimeout 永远不会到点：跳过等待，免得多报一条钩子超时
afterEach(async () => {
  cleanup();
  if (!vi.isFakeTimers()) await new Promise((resolve) => setTimeout(resolve, 0));
});
