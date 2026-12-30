import { RotateCw } from "lucide-react";

interface Props {
  onClick: () => void;
  disabled?: boolean;
  disabledReason?: string;
}

export function ReshuffleButton({ onClick, disabled, disabledReason }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={disabled ? disabledReason : undefined}
      aria-label="换一批"
      className="inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-3 py-1.5 text-sm text-fg-muted ring-1 ring-fg/[0.06] transition-colors duration-instant hover:text-fg disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/50"
    >
      <RotateCw size={14} strokeWidth={1.75} />
      换一批
    </button>
  );
}
