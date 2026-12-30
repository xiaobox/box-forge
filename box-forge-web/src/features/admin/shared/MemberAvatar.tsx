import { useState } from "react";

export function MemberAvatar({ name, avatarUrl }: { name: string; avatarUrl?: string | null }) {
  const [failed, setFailed] = useState(false);
  const initials = name.trim().charAt(0).toLocaleUpperCase() || "?";
  const shape = "h-10 w-10 shrink-0 rounded-full border border-border object-cover";
  return avatarUrl && !failed ? <img src={avatarUrl} alt={name} className={shape} onError={() => setFailed(true)} /> :
    <span aria-hidden="true" className={`${shape} flex items-center justify-center bg-surface-3 text-sm font-semibold text-fg-muted`}>{initials}</span>;
}
