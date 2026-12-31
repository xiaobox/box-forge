import { Monitor, Moon, Sun } from "lucide-react";
import { useId } from "react";
import { useTheme, type ThemePref } from "./useTheme";

const options: Array<{ value: ThemePref; label: string; icon: typeof Sun }> = [
  { value: "light", label: "浅色", icon: Sun },
  { value: "dark", label: "深色", icon: Moon },
  { value: "system", label: "跟随系统", icon: Monitor },
];

export function ThemeToggle() {
  const name = useId();
  const { pref, setPref } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label="切换主题"
      className="inline-flex shrink-0 items-center rounded-full border border-border bg-surface-2/80 p-0.5"
    >
      {options.map(({ value, label, icon: Icon }) => (
        <label key={value} title={label} className="relative flex cursor-pointer">
          <input
            type="radio"
            name={name}
            value={value}
            aria-label={label}
            checked={pref === value}
            onChange={() => setPref(value)}
            className="peer absolute inset-0 size-full cursor-pointer opacity-0"
          />
          <span className="grid size-8 place-items-center rounded-full text-fg-subtle transition-colors duration-short peer-[:hover:not(:checked)]:bg-surface-3 peer-checked:bg-ember-500 peer-checked:text-fg-on-ember peer-checked:shadow-elev-1 peer-focus-visible:ring-2 peer-focus-visible:ring-ember-500">
            <Icon aria-hidden size={16} strokeWidth={pref === value ? 2.25 : 1.75} />
          </span>
        </label>
      ))}
    </div>
  );
}
