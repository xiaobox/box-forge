import { useCallback, useEffect, useState } from "react";

export const DISCOVER_MEDIA_QUALITY_PREF_STORAGE_KEY =
  "box-forge.discover.media-quality.v1";

export type DiscoverMediaQualityPreference = "auto" | "save-data" | "high";
export type DiscoverMediaQualityMode =
  | "thumbnail-only"
  | "hover-upgrade"
  | "eager-upgrade";

/** 卡片首屏 src 选择(无 srcset,单档 900 WebP)。
 *  省流量(thumbnail-only)只用 thumb;其余优先 card preview。
 *  display_url 恒为原图兜底,任一档缺失自然降级。 */
export function resolveCardSrc(
  item: {
    card_preview_url?: string | null;
    thumbnail_url: string | null;
    display_url: string;
  },
  mode: DiscoverMediaQualityMode,
): string {
  if (mode === "thumbnail-only") return item.thumbnail_url ?? item.display_url;
  return item.card_preview_url ?? item.thumbnail_url ?? item.display_url;
}

export interface BrowserNetworkConnection {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  addEventListener?: (type: "change", listener: () => void) => void;
  removeEventListener?: (type: "change", listener: () => void) => void;
}

interface NavigatorWithConnection extends Navigator {
  connection?: BrowserNetworkConnection;
  mozConnection?: BrowserNetworkConnection;
  webkitConnection?: BrowserNetworkConnection;
}

export function readDiscoverMediaQualityPreference(
  storage: Pick<Storage, "getItem"> | null =
    typeof window === "undefined" ? null : window.localStorage,
): DiscoverMediaQualityPreference {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(DISCOVER_MEDIA_QUALITY_PREF_STORAGE_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (raw === "save-data" || raw === "high") return raw;
  return "auto";
}

function getBrowserNetworkConnection(): BrowserNetworkConnection | null {
  if (typeof navigator === "undefined") return null;
  const nav = navigator as NavigatorWithConnection;
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection ?? null;
}

export function resolveDiscoverMediaQualityMode({
  preference,
  connection,
}: {
  preference: DiscoverMediaQualityPreference;
  connection: BrowserNetworkConnection | null | undefined;
}): DiscoverMediaQualityMode {
  if (preference === "save-data") return "thumbnail-only";
  if (preference === "high") return "eager-upgrade";
  if (connection?.saveData) return "thumbnail-only";
  if (connection?.effectiveType && /(^|-)2g$/.test(connection.effectiveType)) {
    return "thumbnail-only";
  }

  return "hover-upgrade";
}

export function useDiscoverMediaQualityMode(): DiscoverMediaQualityMode {
  const readMode = useCallback(
    () =>
      resolveDiscoverMediaQualityMode({
        preference: readDiscoverMediaQualityPreference(),
        connection: getBrowserNetworkConnection(),
      }),
    [],
  );
  const [mode, setMode] = useState<DiscoverMediaQualityMode>(readMode);

  useEffect(() => {
    const connection = getBrowserNetworkConnection();
    const update = () => setMode(readMode());

    connection?.addEventListener?.("change", update);
    window.addEventListener("storage", update);
    return () => {
      connection?.removeEventListener?.("change", update);
      window.removeEventListener("storage", update);
    };
  }, [readMode]);

  return mode;
}
