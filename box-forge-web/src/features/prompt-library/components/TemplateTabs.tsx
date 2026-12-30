import type { DrawerTab } from "../lib/templateFilters";

interface Props {
  active: DrawerTab;
  onChange: (tab: DrawerTab) => void;
}

const TABS: { key: DrawerTab; label: string }[] = [
  { key: "style", label: "风格词库" },
  { key: "mine", label: "我的预设" },
];

export function TemplateTabs({ active, onChange }: Props) {
  return (
    <div role="tablist" className="flex gap-1 rounded-xl border border-border bg-surface-2 p-1">
      {TABS.map((tab) => {
        const on = active === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(tab.key)}
            className={
              "flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition-colors duration-instant " +
              (on
                ? "bg-ember-500 text-fg-on-ember"
                : "text-fg-muted hover:bg-surface-3 hover:text-fg")
            }
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
