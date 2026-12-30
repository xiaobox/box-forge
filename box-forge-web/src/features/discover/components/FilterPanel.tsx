import * as Popover from "@radix-ui/react-popover";
import { useState } from "react";
import type { RefObject } from "react";
import { Button } from "../../../shared/components/forge/Button";
import { cx } from "../../../shared/components/forge/utils";
import { FacetDropdown } from "./FacetDropdown";
import type { FacetDropdownProps } from "./FacetDropdown";
import { shouldIgnoreOutsideInteraction } from "./filterPanelInteraction";
import { orderTagOptions } from "../lib/orderTagOptions";

export interface TagGroup {
  axis: string;
  options: { tag: string; count: number }[];
}

/** Radix `@radix-ui/rect`（react-popper 的 virtualRef 依赖类型）不是本仓库的直接依赖，
 *  不通过 pnpm 严格解析导入；这里 mirror 它唯一用到的形状,只用于下方一处受控 cast。 */
interface Measurable {
  getBoundingClientRect(): DOMRect;
}

export interface FilterPanelProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** 锚定搜索条的「筛选」按钮——面板贴着它展开，不是自己另起一个 trigger。
   *  用 `RefObject<HTMLElement | null>`（非 brief 字面的 `RefObject<HTMLElement>`）：
   *  `useRef<HTMLButtonElement>(null)` 在 React 19 类型下产出的就是前者，仓库内同类
   *  外部锚点 ref（BackToTop.scrollRootRef / useScrollHint / useInfiniteScroll）全走
   *  这个约定，字面类型在真实调用点会被 tsc 拒绝。 */
  anchorRef: RefObject<HTMLElement | null>;
  tagGroups: TagGroup[];
  selectedTags: ReadonlySet<string>;
  onToggleTag: (tag: string, axis: string) => void;
  /** 复用 FacetDropdown 的 single/multi 语义嵌入面板一行。 */
  modelFacet: FacetDropdownProps;
  teamFacet: FacetDropdownProps;
  projectFacet: FacetDropdownProps;
  /** undefined → 「计算中…」；null → 「查看结果」；number → 「查看 N 件」。 */
  total?: number | null;
  appliedCount: number;
  onClearAll: () => void;
}

/** 栏标题副注：同栏内部的布尔语义写在标题上，不指望用户猜「任一 / 全部」。
 *  「用途」轴没有副注（样稿方案 A · LIGHT）。 */
const AXIS_NOTE: Record<string, string> = {
  风格: "任选几个 · 同栏任一即可",
  色调: "与其他栏同时满足",
};

/** 每栏默认只露这么多个 chip，其余收进「展开全部 · 还有 N 个」。每轴最多选 5 个且已选置顶，
 *  所以已选的永远在折叠线以上。 */
export const FILTER_PANEL_VISIBLE_PER_AXIS = 12;
/** 超出可见数不足这么多个时不折叠（为 1–3 个词放一个「展开」按钮不划算）。 */
export const FILTER_PANEL_FOLD_MIN_OVERFLOW = 4;

function formatViewLabel(total: number | null | undefined): string {
  if (total === undefined) return "计算中…";
  if (total === null) return "查看结果";
  return `查看 ${total.toLocaleString("zh-CN")} 件`;
}

interface TagAxisColumnProps {
  group: TagGroup;
  selectedTags: ReadonlySet<string>;
  onToggleTag: (tag: string, axis: string) => void;
}

/** 单栏：标题 + 副注 + 排序后的 chip 行 + 折叠按钮。展开状态是本栏自己的 state——它挂在
 *  Popover.Content 子树里，面板关闭即卸载，重开自然回到折叠，不需要额外的 reset effect。 */
function TagAxisColumn({ group, selectedTags, onToggleTag }: TagAxisColumnProps) {
  const [expanded, setExpanded] = useState(false);
  // 顺序在面板打开后冻结：按打开时的 count 排一次，之后选中/计数变化都不重排——否则
  // 用户点一下整栏就跳位（2026-09-03 实测反馈）。面板关闭即卸载，重开自然按新计数重排。
  // 词表中途长出的新词（纳词）按当时顺序追加到末尾。
  const [frozenOrder, setFrozenOrder] = useState<string[]>([]);
  const byTag = new Map(group.options.map((option) => [option.tag, option]));
  const known = new Set(frozenOrder);
  const fresh = group.options.filter((option) => !known.has(option.tag));
  const orderTags =
    fresh.length > 0 ? frozenOrder.concat(orderTagOptions(fresh).map((o) => o.tag)) : frozenOrder;
  if (fresh.length > 0) {
    // render-time adjust：新词出现时同步更新冻结顺序（本次渲染直接用 orderTags，不等下一帧）
    setFrozenOrder(orderTags);
  }
  const ordered = orderTags.flatMap((tag) => {
    const option = byTag.get(tag);
    return option ? [option] : [];
  });
  const overflow = Math.max(0, ordered.length - FILTER_PANEL_VISIBLE_PER_AXIS);
  // 只多出一两个词还折叠，按钮占的位置和词差不多，反而「显示不完整」：多出不到
  // FILTER_PANEL_FOLD_MIN_OVERFLOW 个就全部展开。
  const foldable = overflow >= FILTER_PANEL_FOLD_MIN_OVERFLOW;
  const visible =
    !foldable || expanded
      ? ordered
      : ordered.filter(
          (option, index) => index < FILTER_PANEL_VISIBLE_PER_AXIS || selectedTags.has(option.tag),
        );
  const hiddenCount = ordered.length - visible.length;

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h4 className="text-xs font-semibold text-fg-muted">{group.axis}</h4>
        {AXIS_NOTE[group.axis] && (
          <span className="whitespace-nowrap font-mono text-2xs tracking-[0.06em] text-fg-subtle">
            {AXIS_NOTE[group.axis]}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {visible.map((option) => {
          const isSelected = selectedTags.has(option.tag);
          const isZero = option.count === 0;
          return (
            <button
              key={option.tag}
              type="button"
              role="checkbox"
              aria-checked={isSelected}
              aria-label={`${option.tag} · ${option.count} 件`}
              onClick={() => onToggleTag(option.tag, group.axis)}
              className={cx(
                "inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-sm transition-colors duration-instant",
                // ring 画在盒内：chip 区是 overflow-y-auto 滚动容器，外描边贴左缘/底缘会被裁掉
                isSelected
                  ? "bg-ember-500/15 font-medium text-ember-text ring-1 ring-inset ring-ember-500"
                  : cx("bg-surface-2 hover:bg-surface-3", isZero ? "text-fg-subtle" : "text-fg"),
              )}
            >
              <span>{option.tag}</span>
              <span className="font-mono text-2xs tabular-nums text-fg-subtle">{option.count}</span>
            </button>
          );
        })}
        {foldable && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={expanded ? `收起${group.axis}标签` : `展开全部${group.axis}标签`}
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex h-7 items-center whitespace-nowrap px-1 text-sm text-fg-muted transition-colors duration-instant hover:text-ember-text"
          >
            {expanded ? "收起" : `展开全部 · 还有 ${hiddenCount} 个`}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * 发现页筛选面板（样稿方案 A · LIGHT · 筛选面板展开）：三栏受控词表 chip 网格
 * （用途/风格/色调）+ 三个 FacetDropdown（模型/团队/项目）+ 底部计数与查看按钮。
 *
 * `modal={false}` + `virtualRef`：面板贴着 SearchBar 的「筛选」按钮展开，但那个
 * 按钮活在 SearchBar 组件里、不是本组件渲染的——用 Radix Popper 的 virtualRef
 * 而不是常规 Trigger，把外部 DOM 节点当作定位锚点（同 FacetDropdown 的
 * `modal={false}` 理由：并排多个筛选控件逐个开关，不需要背景锁滚动/aria-hidden）。
 *
 * 面板整体限高（80vh / 44rem / Radix 算出的锚点下方可用高度三者取小——短视口下 80vh 会
 * 越过视口底，`--radix-popover-content-available-height` 才是真正贴视口的值），三栏 chip 区
 * 内滚兜底；下拉行与底部「查看」按钮留在滚动区之外常驻。
 */
export function FilterPanel({
  open,
  onOpenChange,
  anchorRef,
  tagGroups,
  selectedTags,
  onToggleTag,
  modelFacet,
  teamFacet,
  projectFacet,
  total,
  appliedCount,
  onClearAll,
}: FilterPanelProps) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange} modal={false}>
      {/* virtualRef 类型要求 RefObject<Measurable>（current 非空）；真实锚点 ref 在挂载前
          current 恒为 null（标准 useRef(null) 模式），Radix 内部只在 current 存在时才去测量,
          这里的 cast 只是把我们更宽松的调用方类型对齐到 Radix 的类型声明,不改变运行时行为。 */}
      <Popover.Anchor virtualRef={anchorRef as unknown as RefObject<Measurable>} />
      <Popover.Portal>
        <Popover.Content
          data-testid="filter-panel"
          align="end"
          sideOffset={8}
          collisionPadding={8}
          onInteractOutside={(event) => {
            if (shouldIgnoreOutsideInteraction(event.target as Node | null, anchorRef.current)) {
              event.preventDefault();
            }
          }}
          className={cx(
            "z-50 flex max-h-[min(80vh,44rem,var(--radix-popover-content-available-height,100vh))] w-[calc(100vw-32px)] max-w-[640px] flex-col rounded-lg border border-border-strong bg-surface p-4 shadow-elev-3",
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0",
            "data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1",
          )}
        >
          <div className="min-h-0 flex-1 overflow-y-auto forge-scroll-thin">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-x-6">
              {tagGroups.map((group) => (
                <TagAxisColumn
                  key={group.axis}
                  group={group}
                  selectedTags={selectedTags}
                  onToggleTag={onToggleTag}
                />
              ))}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <FacetDropdown {...modelFacet} />
            <FacetDropdown {...teamFacet} />
            <FacetDropdown {...projectFacet} />
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
            <div className="flex items-center gap-1.5 text-2xs text-fg-subtle">
              <span>已选 {appliedCount} 个条件</span>
              <span aria-hidden>·</span>
              <button
                type="button"
                onClick={onClearAll}
                className="font-medium text-fg-muted underline-offset-2 transition-colors duration-instant hover:text-fg hover:underline"
              >
                清除全部
              </button>
            </div>
            <Button variant="forge" size="sm" onClick={() => onOpenChange(false)}>
              {formatViewLabel(total)}
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
