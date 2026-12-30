/** 画布里的下拉菜单样式（与 AppShell 用户菜单同一套：surface + elev-3 + 180ms 开合）。 */
export const MENU_CONTENT_CLASS =
  "z-50 min-w-36 rounded-lg border border-border bg-surface p-1 shadow-elev-3 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95";
export const MENU_ITEM_CLASS =
  "flex cursor-pointer select-none items-center gap-2 rounded-md px-2.5 py-1.5 text-sm outline-none data-[highlighted]:bg-surface-2";
/** 画布上的菜单：高过可用空间（Radix 按碰撞边界算出）时收起并在菜单里滚动，不越出画布区。 */
export const MENU_FIT_CLASS =
  "max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto forge-scroll-thin";
