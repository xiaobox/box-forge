import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

function makeSeed(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

export function useDiscoverSeed(): { seed: string; reshuffle: () => void } {
  const [params, setParams] = useSearchParams();
  const existing = params.get("s");
  const seed = useMemo(() => existing ?? makeSeed(), [existing]);

  useEffect(() => {
    if (!existing) {
      const next = new URLSearchParams(params);
      next.set("s", seed);
      setParams(next, { replace: true });
    }
  }, [existing, seed, params, setParams]);

  return {
    seed,
    reshuffle: () => {
      const next = new URLSearchParams(params);
      next.set("s", makeSeed());
      setParams(next, { replace: false });
    },
  };
}
