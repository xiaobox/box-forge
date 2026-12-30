import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { cx } from "./utils";

export interface SideNavItem {
  to: string;
  label: string;
  icon: ReactNode;
  description: string;
  end?: boolean;
}

interface Props {
  eyebrow: string;
  title: string;
  icon: ReactNode;
  navAriaLabel: string;
  items: SideNavItem[];
  actions?: ReactNode;
  children: ReactNode;
}

export function SideNavLayout({
  eyebrow,
  title,
  icon,
  navAriaLabel,
  items,
  actions,
  children,
}: Props) {
  return (
    <div className="relative isolate min-h-[calc(100vh-64px)]">
      <div className="bg-bg/40 shadow-header-hairline backdrop-blur-sm">
        <div className="mx-auto flex max-w-[2160px] flex-wrap items-center justify-between gap-4 px-4 py-7 sm:px-8 xl:px-12">
          <div className="flex items-center gap-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-md bg-ember-500/15 text-ember-text">
              {icon}
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-fg-subtle">
                {eyebrow}
              </p>
              <h1 className="font-display text-xl font-bold tracking-tight text-fg">{title}</h1>
            </div>
          </div>
          {actions}
        </div>
      </div>

      <div className="mx-auto flex max-w-[2160px] flex-col gap-6 px-4 py-6 sm:px-8 md:flex-row md:gap-8 xl:px-12">
        <nav
          aria-label={navAriaLabel}
          className="flex shrink-0 flex-row gap-1 overflow-x-auto md:w-52 md:flex-col"
        >
          {items.map(({ to, label, icon, description, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cx(
                  "group flex shrink-0 items-center gap-3 whitespace-nowrap md:whitespace-normal rounded-lg px-3 py-2.5 text-sm transition-colors duration-instant md:flex-row",
                  isActive
                    ? "bg-ember-500/10 text-ember-text"
                    : "text-fg-muted hover:bg-surface-2 hover:text-fg",
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span className={isActive ? "text-ember-text" : "text-fg-subtle group-hover:text-fg-muted"}>
                    {icon}
                  </span>
                  <span className="flex flex-col">
                    <span className={cx("font-medium", isActive && "text-ember-text")}>{label}</span>
                    <span className="hidden text-xs text-fg-subtle md:block">{description}</span>
                  </span>
                  {isActive && (
                    <span
                      aria-hidden
                      className="ml-auto hidden h-4 w-0.5 rounded-full bg-ember-500 md:block"
                    />
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
