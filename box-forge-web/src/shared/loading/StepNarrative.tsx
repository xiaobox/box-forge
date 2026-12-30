import { getNarrative } from "../../data/forgeNarratives";

interface Props {
  state: "queued" | "running" | "succeeded" | "failed";
  progress: number | null;
  /** model_id; used to look up provider-specific phrasing */
  modelId?: string;
}

export function StepNarrative({ state, progress, modelId }: Props) {
  if (state === "succeeded" || state === "failed") return null;
  const text = getNarrative(state, progress, modelId);
  return (
    <p className="text-sm text-fg-muted text-center mt-3 transition-opacity duration-medium ease-move">
      {text}
    </p>
  );
}
