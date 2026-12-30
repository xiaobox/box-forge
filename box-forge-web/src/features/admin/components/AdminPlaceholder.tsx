import { BoxMascot } from "../../../shared/loading";

export function AdminPlaceholder({ module }: { module: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-20 text-center">
      <BoxMascot size={64} />
      <div>
        <h2 className="font-display text-xl font-semibold text-fg">{module} · 建设中</h2>
        <p className="mt-1.5 text-sm text-fg-muted">这间工坊正在搭建，很快就能在这里开工。</p>
      </div>
    </div>
  );
}
