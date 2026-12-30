import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemePref } from "./useTheme";

const options: Array<{ value: ThemePref; label: string; icon: typeof Sun }> = [
  { value: "light", label: "亮色 · 工坊白昼", icon: Sun },
  { value: "dark", label: "暗色 · 锻造夜班", icon: Moon },
  { value: "system", label: "跟随系统", icon: Monitor },
];

export function ThemeToggle() {
  const { pref, resolved, setPref } = useTheme();
  const Icon = resolved === "light" ? Sun : Moon;

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          aria-label="切换主题"
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-fg-muted transition-[background,color] duration-instant ease-move hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 data-[state=open]:bg-surface-2 data-[state=open]:text-fg"
        >
          <Icon
            size={18}
            strokeWidth={1.75}
            className="transition-transform duration-medium ease-enter"
          />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className="z-50 min-w-[200px] overflow-hidden rounded-lg bg-surface p-1.5 shadow-elev-3 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95"
        >
          <DropdownMenu.Label className="px-2.5 py-1.5 text-2xs font-semibold uppercase tracking-[0.12em] text-fg-subtle">
            主题
          </DropdownMenu.Label>
          {options.map(({ value, label, icon: ItemIcon }) => {
            const selected = pref === value;
            return (
              <DropdownMenu.Item
                key={value}
                onSelect={() => setPref(value)}
                className={
                  "group flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm outline-none transition-colors duration-instant " +
                  (selected
                    ? "bg-ember-500/[0.12] text-ember-text"
                    : "text-fg-muted hover:bg-surface-2 hover:text-fg focus:bg-surface-2 focus:text-fg")
                }
              >
                <ItemIcon size={14} strokeWidth={1.75} className="shrink-0" />
                <span className="flex-1">{label}</span>
                {selected && (
                  <span className="h-1.5 w-1.5 rounded-full bg-ember-500" aria-hidden />
                )}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
