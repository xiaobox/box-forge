import { useRef, useState, type ReactNode } from "react";
import { relativeTime } from "../../../lib/relativeTime";
import type { CanvasTemplateListItem } from "../types";
import { TemplateCover } from "./TemplateCover";
import { templateOwnerText } from "./templateOwner";
import { TemplateOwnerLabel } from "./TemplateOwnerLabel";

type Trigger = "hover" | "focus";

interface Props {
  item: CanvasTemplateListItem;
  onOpen: (item: CanvasTemplateListItem) => void;
  /** 右上角「⋯」（我的模版 / 系统管理员看系统模版，任务 26）：放在打开按钮之外，不嵌套按钮。 */
  menu?: ReactNode;
}

/**
 * 模版卡片（spec §8.1）：与「最近画布」卡片同一个外观与列宽；封面 + 名称 +「系统模版」小标签或归属人 + 更新于 + 节点数。
 * 整块是一个按钮，点一下打开预览；键盘焦点环画在卡片外沿（同「最近画布」卡片），封面不会把它盖住。悬停或键盘聚焦（focus-visible）都算「想看」：任一还在就算同一次，都没了才停。
 */
/** 读屏名称：模版名 + 归属 + 更新于 + 节点数（选模版的依据，不能只念名字）。 */
function cardLabel(item: CanvasTemplateListItem): string {
  const owner = templateOwnerText(item);
  return [`预览模版：${item.title}`, owner, `更新于 ${relativeTime(item.updated_at)}`, `${item.node_count} 个节点`]
    .filter(Boolean)
    .join("，");
}

export function TemplateCard({ item, onOpen, menu }: Props) {
  const owner = templateOwnerText(item);
  const triggers = useRef<Record<Trigger, boolean>>({ hover: false, focus: false });
  const sessions = useRef(0);
  const [playSession, setPlaySession] = useState<number | null>(null);
  const toggle = (trigger: Trigger, on: boolean) => {
    const was = triggers.current.hover || triggers.current.focus;
    triggers.current[trigger] = on;
    const now = triggers.current.hover || triggers.current.focus;
    if (now && !was) {
      sessions.current += 1;
      setPlaySession(sessions.current);
    } else if (!now && was) {
      setPlaySession(null);
    }
  };
  return (
    <article className="group/card relative flex flex-col overflow-hidden rounded-lg border border-border bg-surface transition-[border-color,box-shadow,transform] duration-medium ease-move hover:-translate-y-0.5 hover:border-border-strong hover:shadow-elev-2 has-[>button:focus-visible]:ring-2 has-[>button:focus-visible]:ring-ember-500/40">
      <button
        type="button"
        aria-label={cardLabel(item)}
        onClick={() => onOpen(item)}
        onMouseEnter={() => toggle("hover", true)}
        onMouseLeave={() => toggle("hover", false)}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) toggle("focus", true);
        }}
        onBlur={() => toggle("focus", false)}
        className="flex flex-col rounded-lg text-left focus-visible:outline-none"
      >
        <TemplateCover item={item} playSession={playSession} />
        <span className="flex min-w-0 flex-col gap-1 px-3 py-2.5">
          <span className="truncate text-sm font-medium text-fg" title={item.title}>
            {item.title}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-2xs text-fg-subtle">
            {owner !== null && (
              <>
                <TemplateOwnerLabel template={item} />
                <span aria-hidden>·</span>
              </>
            )}
            <span className="tabular shrink-0">更新于 {relativeTime(item.updated_at)}</span>
            <span aria-hidden>·</span>
            <span className="tabular shrink-0">{item.node_count} 个节点</span>
          </span>
        </span>
      </button>
      {menu && <div className="absolute right-2 top-2">{menu}</div>}
    </article>
  );
}
