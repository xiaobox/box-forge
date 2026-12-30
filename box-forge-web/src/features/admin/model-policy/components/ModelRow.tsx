import { ProviderChip } from "../../../../shared/components/forge/ProviderIcon";
import { PolicyToggle } from "./PolicyToggle";

interface Props {
  modelId: string;
  displayName: string;
  available: boolean;
  reason: string;
  onToggle: () => void;
}

export function ModelRow({ modelId, displayName, available, reason, onToggle }: Props) {
  return (
    <div className="flex items-center gap-3 rounded-lg px-3 py-2 transition-colors duration-instant hover:bg-surface-2/50">
      <ProviderChip modelId={modelId} size={13} />
      <div className="min-w-0 flex-1">
        <div className={`truncate text-sm font-medium ${available ? "text-fg" : "text-fg-subtle"}`}>
          {displayName}
        </div>
        <div className="truncate font-mono text-2xs text-fg-subtle">{modelId}</div>
      </div>
      {!available && reason && (
        <span className="shrink-0 rounded-full bg-surface-3/70 px-2 py-0.5 text-2xs text-fg-muted">
          {reason}
        </span>
      )}
      <PolicyToggle on={available} onToggle={onToggle} label={`${displayName} 可用`} size="sm" />
    </div>
  );
}
