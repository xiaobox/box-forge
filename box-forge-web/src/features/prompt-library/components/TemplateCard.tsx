import { Check, Pencil, Trash2 } from "lucide-react";
import type { PromptTemplate } from "../../../lib/types";
import { Button, IconButton } from "../../../shared/components/forge";
import { ownerLabel } from "../lib/templateFilters";

interface Props {
  template: PromptTemplate;
  onApply: (t: PromptTemplate) => void;
  onEdit: (t: PromptTemplate) => void;
  onDelete: (t: PromptTemplate) => void;
}

export function TemplateCard({ template, onApply, onEdit, onDelete }: Props) {
  const showActions = template.is_mine || template.can_delete;
  return (
    <article className="group flex h-full flex-col rounded-lg border border-border bg-surface p-4 transition-[background-color,border-color,box-shadow,transform] duration-medium ease-move hover:-translate-y-0.5 hover:border-border-strong hover:bg-surface-2 hover:shadow-elev-2">
      <header className="flex items-start justify-between gap-2">
        <h3 className="font-display text-sm font-bold leading-snug tracking-tight text-fg">
          {template.title}
        </h3>
        {showActions && (
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-instant group-hover:opacity-100 focus-within:opacity-100">
            {template.is_mine && (
              <IconButton variant="ghost" size="sm" label="编辑" onClick={() => onEdit(template)}>
                <Pencil size={13} strokeWidth={1.75} />
              </IconButton>
            )}
            {template.can_delete && (
              <IconButton variant="danger" size="sm" label="删除" onClick={() => onDelete(template)}>
                <Trash2 size={13} strokeWidth={1.75} />
              </IconButton>
            )}
          </div>
        )}
      </header>

      <p className="mt-1.5 line-clamp-3 flex-1 text-xs leading-relaxed text-fg-muted">
        {template.prompt}
      </p>

      {template.tags.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1">
          {template.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-border bg-surface-2/60 px-2 py-0.5 text-[10px] font-medium text-fg-muted"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      <footer className="mt-3 flex items-center justify-between gap-2 border-t border-border/60 pt-3">
        <span className="min-w-0 truncate text-[10px] text-fg-subtle">
          {ownerLabel(template)}
          {template.project_name ? ` · ${template.project_name}` : ""}
        </span>
        <Button
          variant="forge"
          size="sm"
          iconLeft={<Check size={13} strokeWidth={2.5} />}
          onClick={() => onApply(template)}
          className="shrink-0"
        >
          应用
        </Button>
      </footer>
    </article>
  );
}
