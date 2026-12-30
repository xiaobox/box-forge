import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { AlertTriangle, Archive, FileText, Trash2 } from "lucide-react";
import { ProviderIcon } from "../../../shared/components/forge";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  promptExcerpt: string;
  modelLabel: string;
  modelId: string;
  onConfirm: () => void;
  isPending?: boolean;
  errorMessage?: string;
  /** true → 视频量词「这条」；false / undefined → 图像量词「这张」 */
  isVideo?: boolean;
  /** true → 语音量词「这段」；优先级高于 isVideo。 */
  isAudio?: boolean;
  /** true → 文本量词「这段文本」；优先级最高。 */
  isText?: boolean;
}

const PROMPT_EXCERPT_LIMIT = 56;

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max).trimEnd() + "…";
}

interface Impact {
  icon: React.ReactNode;
  text: string;
}

const IMPACTS: Impact[] = [
  {
    icon: <Archive size={16} strokeWidth={1.75} />,
    text: "作品将从工坊移除，不再出现在首页与作品库中。",
  },
  {
    icon: <FileText size={16} strokeWidth={1.75} />,
    text: "对应的源文件、生成记录将一并清理。",
  },
  {
    icon: <AlertTriangle size={16} strokeWidth={1.75} />,
    text: "此操作不可撤销，无法恢复。",
  },
];

export function DeleteConfirmDialog({
  open,
  onOpenChange,
  promptExcerpt,
  modelLabel,
  modelId,
  onConfirm,
  isPending = false,
  errorMessage,
  isVideo = false,
  isAudio = false,
  isText = false,
}: Props) {
  const measure = isText || isAudio ? "段" : isVideo ? "条" : "张";
  const noun = isText ? "文本" : "作品";
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay
          className="delete-confirm-overlay fixed inset-0 z-50 backdrop-blur-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0"
        />
        <AlertDialog.Content
          className="delete-confirm-dialog fixed left-1/2 top-1/2 z-50 w-[calc(100vw-32px)] max-w-[600px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[18px] border outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95"
        >
          <div
            aria-hidden
            className="delete-confirm-glow pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full"
          />
          <div
            aria-hidden
            className="delete-confirm-hairline pointer-events-none absolute inset-x-0 top-0 h-px"
          />

          <div className="relative px-5 pb-5 pt-5 sm:px-8 sm:pb-7 sm:pt-7">
            <div className="flex items-start justify-between gap-5">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[12px] font-semibold uppercase tracking-[0.2em] text-[color:var(--delete-subtle)]">
                  <span className="text-ember-text">PERMANENT</span>
                  <span className="mx-2.5 text-[color:var(--delete-subtle)]">/</span>
                  <span>不可撤销</span>
                </p>
                <AlertDialog.Title className="mt-3.5 font-display text-[25px] font-bold leading-[1.12] text-[color:var(--delete-fg)] sm:text-[28px]">
                  永久删除这{measure}{noun}？
                </AlertDialog.Title>
                <AlertDialog.Description className="mt-2.5 text-[14px] leading-relaxed text-[color:var(--delete-muted)]">
                  此操作将不可撤销，请确认是否继续。
                </AlertDialog.Description>
              </div>
              <div
                aria-hidden
                className="delete-confirm-trash-plate flex h-14 w-14 shrink-0 items-center justify-center rounded-[16px] border text-ember-text sm:h-16 sm:w-16"
              >
                <Trash2 size={24} strokeWidth={1.7} />
              </div>
            </div>

            <div className="delete-confirm-card mt-7 flex min-h-[74px] items-center gap-3.5 rounded-[12px] border px-4 py-3.5">
              <div
                aria-hidden
                className="delete-confirm-provider-plate flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border"
              >
                <ProviderIcon modelId={modelId} size={22} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-[16px] font-bold text-[color:var(--delete-fg)]">
                  {truncate(promptExcerpt, PROMPT_EXCERPT_LIMIT)}
                </p>
                <p className="mt-1 truncate font-mono text-[12px] text-[color:var(--delete-subtle)]">
                  <span className="text-[color:var(--delete-muted)]">{modelLabel}</span>
                  <span className="mx-1.5 text-[color:var(--delete-subtle)]">·</span>
                  {modelId}
                </p>
              </div>
            </div>

            <p className="mt-6 text-[13px] leading-relaxed text-[color:var(--delete-subtle)]">
              删除后将产生以下影响
            </p>
            <ul className="mt-2.5 space-y-2">
              {IMPACTS.map((it, i) => (
                <li
                  key={i}
                  className="delete-confirm-row flex min-h-[46px] items-center gap-3.5 rounded-[10px] border px-4 py-2.5"
                >
                  <span aria-hidden className="shrink-0 text-ember-text">
                    {it.icon}
                  </span>
                  <span className="text-[13px] leading-relaxed text-[color:var(--delete-muted)] sm:text-[14px]">
                    {it.text}
                  </span>
                </li>
              ))}
            </ul>

            {errorMessage && (
              <div
                role="alert"
                className="mt-4 rounded-md border border-error/25 bg-error/[0.07] px-3 py-2 text-[13px] leading-relaxed text-error"
              >
                {errorMessage}
              </div>
            )}

            <div className="mt-7 flex items-center justify-end gap-6">
              <AlertDialog.Cancel asChild>
                <button
                  type="button"
                  className="h-10 px-2 text-[14px] font-medium text-[color:var(--delete-muted)] underline-offset-4 transition-colors duration-instant hover:text-[color:var(--delete-fg)] hover:underline focus-visible:underline focus-visible:outline-none"
                >
                  取消
                </button>
              </AlertDialog.Cancel>
              <button
                type="button"
                onClick={onConfirm}
                disabled={isPending}
                className="delete-confirm-confirm inline-flex h-12 min-w-[130px] items-center justify-center rounded-[10px] border bg-transparent px-5 text-[14px] font-semibold text-ember-text transition-colors duration-instant hover:bg-ember-500/10 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isPending ? "删除中…" : "确认删除"}
              </button>
            </div>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
