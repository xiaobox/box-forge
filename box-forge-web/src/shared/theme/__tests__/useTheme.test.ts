import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useTheme } from "../useTheme";

const key = "box-forge-theme";

beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const meta = document.createElement("meta");
  meta.name = "theme-color";
  document.head.append(meta);
});

afterEach(() => {
  document.querySelector('meta[name="theme-color"]')?.remove();
  delete document.documentElement.dataset.theme;
  localStorage.removeItem(key);
  vi.unstubAllGlobals();
});

it.each([null, "invalid"])("新用户或未知偏好 %s 默认深色，即使系统为浅色", (stored) => {
  if (stored) localStorage.setItem(key, stored);
  const { result } = renderHook(useTheme);
  expect(result.current.pref).toBe("dark");
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#161616");
});

it.each(["light", "system"])("尊重已保存的 %s 偏好，同步浏览器主题色", (pref) => {
  localStorage.setItem(key, pref);
  const { result } = renderHook(useTheme);
  expect(result.current.pref).toBe(pref);
  expect(result.current.resolved).toBe("light");
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#FCFCFB");
  act(() => result.current.setPref("dark"));
  expect(localStorage.getItem(key)).toBe("dark");
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#161616");
});

it("另一标签页切换外观时同步选项和文档背景，不回写旧偏好", () => {
  const { result } = renderHook(useTheme);
  const persist = vi.spyOn(window.localStorage, "setItem");
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key, newValue: "light" }));
  });
  expect(result.current.pref).toBe("light");
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(persist).not.toHaveBeenCalled();
  persist.mockRestore();
});

it("跟随系统响应亮暗变化，手动选择后保持用户选择", () => {
  const media = new EventTarget() as MediaQueryList;
  Object.defineProperty(media, "matches", { value: true, configurable: true });
  vi.stubGlobal("matchMedia", () => media);
  localStorage.setItem(key, "system");
  const { result } = renderHook(useTheme);
  expect(result.current.resolved).toBe("light");
  act(() => {
    Object.defineProperty(media, "matches", { value: false, configurable: true });
    media.dispatchEvent(new Event("change"));
  });
  expect(result.current.resolved).toBe("dark");
  expect(localStorage.getItem(key)).toBe("system");
  act(() => result.current.setPref("light"));
  act(() => media.dispatchEvent(new Event("change")));
  expect(result.current.resolved).toBe("light");
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#FCFCFB");
});

it("无法使用本地存储时仍可切换，登录后继续沿用当前偏好", () => {
  const blocked = () => { throw new DOMException("Blocked", "SecurityError"); };
  const get = vi.spyOn(window.localStorage, "getItem").mockImplementation(blocked);
  const set = vi.spyOn(window.localStorage, "setItem").mockImplementation(blocked);
  try {
    const { result, unmount } = renderHook(useTheme);
    act(() => result.current.setPref("light"));
    expect(result.current.resolved).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    unmount();
    const workspace = renderHook(useTheme);
    expect(workspace.result.current.pref).toBe("light");
    act(() => window.dispatchEvent(new StorageEvent("storage", { key, newValue: null })));
    expect(workspace.result.current.pref).toBe("dark");
  } finally {
    get.mockRestore();
    set.mockRestore();
  }
});
