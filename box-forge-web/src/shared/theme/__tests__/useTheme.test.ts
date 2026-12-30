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
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#09090B");
});

it.each(["light", "system"])("尊重已保存的 %s 偏好，同步浏览器主题色", (pref) => {
  localStorage.setItem(key, pref);
  const { result } = renderHook(useTheme);
  expect(result.current.pref).toBe(pref);
  expect(result.current.resolved).toBe("light");
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#F7F7F8");
  act(() => result.current.setPref("dark"));
  expect(localStorage.getItem(key)).toBe("dark");
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#09090B");
});
