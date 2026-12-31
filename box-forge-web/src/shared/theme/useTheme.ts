import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";

export type ThemePref = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "box-forge-theme";
const SYSTEM_QUERY = "(prefers-color-scheme: light)";
const toolbar = { light: "#FCFCFB", dark: "#161616" };
// Preserve a choice across login and route changes when storage writes fail.
let temporaryPref: ThemePref | undefined;

function parsePref(value: string | null): ThemePref {
  return value === "light" || value === "system" ? value : "dark";
}

function readPref(): ThemePref {
  if (temporaryPref) return temporaryPref;
  try {
    return parsePref(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return "dark";
  }
}

function systemTheme(): ResolvedTheme {
  return window.matchMedia?.(SYSTEM_QUERY).matches ? "light" : "dark";
}

function subscribeSystem(notify: () => void) {
  const query = window.matchMedia?.(SYSTEM_QUERY);
  query?.addEventListener("change", notify);
  return () => query?.removeEventListener("change", notify);
}

function ignoreSystem() {
  return () => {};
}

export function useTheme() {
  const [pref, setPreference] = useState<ThemePref>(readPref);
  const system = useSyncExternalStore(
    pref === "system" ? subscribeSystem : ignoreSystem,
    systemTheme,
    () => "dark" as const,
  );
  const resolved = pref === "system" ? system : pref;

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = resolved;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", toolbar[resolved]);
  }, [resolved]);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      if (event.storageArea && event.storageArea !== window.localStorage) return;
      temporaryPref = undefined;
      setPreference(parsePref(event.newValue));
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  function setPref(next: ThemePref) {
    setPreference(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
      temporaryPref = undefined;
    } catch {
      temporaryPref = next;
    }
  }

  return { pref, resolved, setPref };
}
