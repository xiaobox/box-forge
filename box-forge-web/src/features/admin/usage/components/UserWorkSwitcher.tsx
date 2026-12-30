import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Compass } from "lucide-react";
import { cx } from "../../../../shared/components/forge/utils";
import { DisabledUserBadge } from "../../components/DisabledUserBadge";

/** 切换器列表里的一个「有产能用户」（派生自 useUsageStats("user") 的 rows）。 */
export interface WorkUser {
  userId: string;
  name: string;
  initials: string | null;
  /** 当前团队（行 sublabel）；可空。 */
  sublabel: string | null;
  /** 历史产出作品数（含已删除 asset），列表右侧展示。 */
  total: number;
  /** 中英双名搜索文本（label 英文优先，靠这里中文也能命中）；缺省回落 name。 */
  search?: string;
  /** 已停用：候选项与页头标「已停用」。 */
  disabled?: boolean;
}

interface Props {
  /** 作用域内有产能成员清单（已按产能降序，由页面传入）。 */
  users: WorkUser[];
  /** 当前正在查看的成员 id。 */
  currentUserId: string;
  /** 点选某成员 → 切换。 */
  onSelect: (userId: string) => void;
  /** 页头身份态:视觉上替代成员名,但仍保留下拉/搜索能力。 */
  variant?: "control" | "identity";
  /** 输入的搜索词变了（含清空）：页面据此去查范围内成员（计划 D47）；不给就只在本地过滤。 */
  onQueryChange?: (query: string) => void;
}

interface ListboxRect {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
}

const CJK_RE = /[\u2E80-\u9FFF\uF900-\uFAFF]/;
const LISTBOX_MARGIN = 8;
const LISTBOX_MIN_WIDTH = 220;
const LISTBOX_MIN_HEIGHT = 160;
const LISTBOX_MAX_HEIGHT = 288;
const LISTBOX_MIN_BELOW_SPACE = 180;
const IDENTITY_POPUP_WIDTH = 390;
const CONTROL_POPUP_WIDTH = 320;

function estimateIdentityWidth(name: string): string {
  const units = Array.from(name).reduce((sum, ch) => {
    return sum + (CJK_RE.test(ch) ? 1 : 0.56);
  }, 0);
  const em = Math.min(Math.max(units + 2.4, 5.5), 13.5);
  return `${em.toFixed(1)}em`;
}

function computeListboxRect(anchor: DOMRect, popupWidth: number): ListboxRect {
  const width = Math.min(
    Math.max(popupWidth, anchor.width),
    Math.max(LISTBOX_MIN_WIDTH, window.innerWidth - LISTBOX_MARGIN * 2),
  );
  const left = Math.min(
    Math.max(anchor.left, LISTBOX_MARGIN),
    Math.max(LISTBOX_MARGIN, window.innerWidth - width - LISTBOX_MARGIN),
  );
  const preferredTop = anchor.bottom + 6;
  const below = window.innerHeight - preferredTop - LISTBOX_MARGIN;
  const above = anchor.top - LISTBOX_MARGIN - 6;
  const openAbove = below < LISTBOX_MIN_BELOW_SPACE && above > below;
  const maxHeight = Math.max(
    LISTBOX_MIN_HEIGHT,
    Math.min(LISTBOX_MAX_HEIGHT, openAbove ? above : below),
  );
  const top = openAbove
    ? Math.max(LISTBOX_MARGIN, anchor.top - maxHeight - 6)
    : preferredTop;
  return { left, top, width, maxHeight };
}

/**
 * 用户作品页成员切换器：搜索 + 切换合一的下拉框。关闭态显示当前成员名，
 * 聚焦展开作用域内「有产能成员」列表（来自 stats(dimension=user) 行，避免另建
 * 用户端点，ADR-7），输入即过滤、点选/回车即切换。当前成员的角色·团队 meta
 * 由页面承载，此处只负责选择。
 */
export function UserWorkSwitcher({ users, currentUserId, onSelect, variant = "control", onQueryChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // 搜索词变了（含清空）同时告诉页面；引用随 onQueryChange 稳定（页面传的是 useState 的 setter），
  // 下面「点组件外」的 effect 依赖它也不会反复重挂监听（react-hooks/exhaustive-deps 是 error）
  const changeQuery = useCallback(
    (next: string) => {
      setQuery(next);
      onQueryChange?.(next);
    },
    [onQueryChange],
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [listboxRect, setListboxRect] = useState<ListboxRect | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listboxRef = useRef<HTMLDivElement | null>(null);

  const currentName = useMemo(
    () => users.find((u) => u.userId === currentUserId)?.name ?? "",
    [users, currentUserId],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => (u.search ?? u.name).toLowerCase().includes(q));
  }, [users, query]);

  // 点组件外关闭(收起并清空 query)
  useEffect(() => {
    if (!open) return;
    function onDocMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        !listboxRef.current?.contains(target)
      ) {
        setOpen(false);
        changeQuery("");
      }
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [open, changeQuery]);

  function choose(userId: string) {
    onSelect(userId);
    setOpen(false);
    changeQuery("");
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      setOpen(false);
      changeQuery("");
      return;
    }
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") setOpen(true);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const u = filtered[activeIndex];
      if (u) choose(u.userId);
    }
  }

  const identity = variant === "identity";
  const identityWidth = estimateIdentityWidth(currentName);
  const popupWidth = identity ? IDENTITY_POPUP_WIDTH : CONTROL_POPUP_WIDTH;

  useLayoutEffect(() => {
    if (!open) {
      setListboxRect(null);
      return;
    }

    function updateListboxRect() {
      const root = rootRef.current;
      if (!root) return;
      setListboxRect(computeListboxRect(root.getBoundingClientRect(), popupWidth));
    }

    updateListboxRect();
    window.addEventListener("resize", updateListboxRect);
    window.addEventListener("scroll", updateListboxRect, true);
    return () => {
      window.removeEventListener("resize", updateListboxRect);
      window.removeEventListener("scroll", updateListboxRect, true);
    };
  }, [open, popupWidth]);

  return (
    <div
      ref={rootRef}
      data-testid="user-switcher"
      style={identity ? { width: identityWidth } : undefined}
      className={cx("relative", identity ? "min-w-0 max-w-[13.5rem]" : "w-full max-w-[260px]")}
    >
      <div className="relative">
        {!identity && (
          <Compass
            size={15}
            strokeWidth={1.75}
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle"
          />
        )}
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls="user-switch-listbox"
          aria-activedescendant={
            open && filtered[activeIndex] ? `user-switch-opt-${filtered[activeIndex].userId}` : undefined
          }
          aria-autocomplete="list"
          aria-label="搜索并切换查看用户作品"
          value={open ? query : currentName}
          placeholder={currentName || "搜索成员"}
          onFocus={() => {
            setOpen(true);
            changeQuery("");
            setActiveIndex(0);
          }}
          onChange={(e) => {
            changeQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onKeyDown}
          className={cx(
            "w-full outline-none transition-colors duration-instant focus-visible:ring-2 focus-visible:ring-ember-500/25",
            identity
              ? cx(
                  "h-8 rounded-md border border-transparent bg-transparent pr-6 text-base font-semibold text-fg hover:bg-surface-2/55 focus-visible:border-border-strong/70 focus-visible:bg-surface-2/60",
                  open ? "pl-2.5" : "pl-0",
                )
              : "h-8 rounded-md border border-border bg-surface-2/70 pl-9 pr-8 text-sm text-fg hover:border-border-strong/70 hover:bg-surface-2 focus-visible:border-ember-500/60",
          )}
        />
        <ChevronDown
          size={16}
          strokeWidth={1.75}
          aria-hidden
          className={cx(
            "pointer-events-none absolute top-1/2 -translate-y-1/2 text-fg-muted transition-transform duration-instant",
            identity ? "right-1" : "right-3",
            open && "rotate-180",
          )}
        />
      </div>

      {open && listboxRect && createPortal(
        <div
          ref={listboxRef}
          id="user-switch-listbox"
          role="listbox"
          aria-label="切换成员作品"
          style={{
            left: listboxRect.left,
            top: listboxRect.top,
            width: listboxRect.width,
            maxHeight: listboxRect.maxHeight,
          }}
          className="fixed z-[1000] overflow-auto rounded-lg border border-border bg-surface p-1 shadow-elev-3"
        >
          {filtered.length === 0 ? (
            <p className="px-3 py-2 text-sm text-fg-subtle">没有匹配的成员</p>
          ) : (
            filtered.map((u, i) => {
              const active = u.userId === currentUserId;
              const highlighted = i === activeIndex;
              return (
                <button
                  key={u.userId}
                  id={`user-switch-opt-${u.userId}`}
                  type="button"
                  role="option"
                  aria-selected={active}
                  ref={
                    highlighted
                      ? (el) => {
                          // 键盘高亮项滚入视野；jsdom 未实现 scrollIntoView，吞掉即可。
                          try {
                            el?.scrollIntoView({ block: "nearest" });
                          } catch {
                            /* noop */
                          }
                        }
                      : undefined
                  }
                  onMouseEnter={() => setActiveIndex(i)}
                  onClick={() => choose(u.userId)}
                  className={cx(
                    "grid w-full grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors duration-instant",
                    highlighted ? "bg-surface-2" : "",
                    active ? "text-ember-700 dark:text-ember-200" : "text-fg",
                  )}
                >
                  <span
                    aria-hidden
                    className={cx(
                      "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-2xs font-semibold",
                      u.sublabel && "row-span-2 self-center",
                      active
                        ? "bg-ember-500/20 text-ember-700 dark:text-ember-200"
                        : "bg-surface-3 text-fg-subtle",
                    )}
                  >
                    {u.initials ?? u.name.slice(0, 1)}
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="min-w-0 truncate font-medium leading-5">{u.name}</span>
                    {u.disabled && <DisabledUserBadge />}
                  </span>
                  <span className="justify-self-end rounded-full bg-surface-2 px-1.5 py-0.5 tabular-nums text-2xs text-fg-subtle">
                    {u.total} 产出
                  </span>
                  {u.sublabel && (
                    <span className="col-start-2 min-w-0 truncate text-2xs leading-4 text-fg-subtle">
                      {u.sublabel}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
