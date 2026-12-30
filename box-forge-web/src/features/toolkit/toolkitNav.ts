import { Scissors } from "lucide-react";
import { createElement } from "react";
import type { SideNavItem } from "../../shared/components/forge";

export const TOOLKIT_NAV: SideNavItem[] = [
  {
    to: "/toolkit/sprite",
    label: "精灵拆分",
    description: "图集去背 → 独立透明 PNG",
    icon: createElement(Scissors, { size: 16, strokeWidth: 1.75 }),
    end: false,
  },
];
