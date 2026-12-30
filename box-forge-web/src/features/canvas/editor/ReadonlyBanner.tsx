import { Eye } from "lucide-react";

/** 只读查看（spec §9.3）：顶部固定一行，说清在看谁的画布。 */
export function ReadonlyBanner({ owner }: { owner: string }) {
  return (
    <div
      role="note"
      className="flex h-9 shrink-0 items-center justify-center gap-2 border-b border-spark-500/20 bg-spark-500/10 text-xs font-medium text-spark-text"
    >
      <Eye size={13} strokeWidth={2} aria-hidden />
      {`正在查看 ${owner} 的画布 · 只读`}
    </div>
  );
}
