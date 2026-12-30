import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

type ReuseCommandSource = "none" | "reuse" | "restore";

export interface ReuseCommand {
  id: string | undefined;
  key: number;
}

interface ReuseCommandState extends ReuseCommand {
  source: ReuseCommandSource;
}

let reuseCommandSeq = 0;

function nextReuseCommandKey() {
  reuseCommandSeq += 1;
  return reuseCommandSeq;
}

/**
 * Treat ?reuse=<generation_id> as a one-shot command, not route state.
 *
 * The form stays mounted when users trigger "再次生成" from the current /t2i or
 * /t2v page, so reading search params only during mount misses later clicks.
 * The module-level command key also survives route unmount/remount, so clicking
 * different assets from the same generation never reuses a stale hot query
 * result from the previous form instance.
 */
export function useReuseCommandFromUrl(
  restoreFromGenerationId: string | undefined,
): ReuseCommand {
  const [searchParams, setSearchParams] = useSearchParams();
  const [command, setCommand] = useState<ReuseCommandState>({
    id: undefined,
    key: 0,
    source: "none",
  });

  // Latest ?g= restore id, readable inside the reuse effect without making it a
  // dependency (which would re-run the reuse handler on every route change).
  const restoreIdRef = useRef(restoreFromGenerationId);
  restoreIdRef.current = restoreFromGenerationId;
  // The ?g= that coexisted with the reuse we just processed. Clearing ?reuse=
  // leaves that stale ?g= behind for one render; it must not clobber the reuse.
  // A *different* ?g= later (e.g. opening another in-flight task) is a genuine
  // restore and must win — so we suppress only this exact stale id, not forever.
  const reuseSuppressedRestoreIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const explicit = searchParams.get("reuse");
    if (!explicit) return;

    reuseSuppressedRestoreIdRef.current = restoreIdRef.current;
    setCommand({
      id: explicit,
      key: nextReuseCommandKey(),
      source: "reuse",
    });

    const next = new URLSearchParams(searchParams);
    next.delete("reuse");
    setSearchParams(next, { replace: true });
    // Only clear ?reuse=. The page-level ?g= is still needed by result polling.
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (searchParams.has("reuse")) return;

    setCommand((prev) => {
      if (restoreFromGenerationId) {
        if (
          prev.source === "reuse" &&
          restoreFromGenerationId === reuseSuppressedRestoreIdRef.current
        ) {
          return prev;
        }
        if (prev.id === restoreFromGenerationId) return prev;

        return {
          id: restoreFromGenerationId,
          key: nextReuseCommandKey(),
          source: "restore",
        };
      }

      if (prev.source === "restore") {
        return { id: undefined, key: prev.key, source: "none" };
      }

      return prev;
    });
  }, [restoreFromGenerationId, searchParams]);

  return command;
}
