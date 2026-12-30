import { Wrench } from "lucide-react";
import { Outlet } from "react-router-dom";
import { SideNavLayout } from "../../shared/components/forge";
import { TOOLKIT_NAV } from "./toolkitNav";

export function ToolkitShell() {
  return (
    <SideNavLayout
      eyebrow="· toolkit"
      title="工具箱"
      icon={<Wrench size={18} strokeWidth={1.75} />}
      navAriaLabel="工具箱导航"
      items={TOOLKIT_NAV}
    >
      <Outlet />
    </SideNavLayout>
  );
}
