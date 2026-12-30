import { Key, Settings2 } from "lucide-react";
import { Outlet } from "react-router-dom";
import { SideNavLayout } from "../../shared/components/forge";

const settingsNav = [
  {
    to: "/settings/api-tokens",
    label: "API Tokens",
    icon: <Key size={16} strokeWidth={1.75} />,
    description: "管理 CLI 访问凭证",
  },
] as const;

/**
 * Settings parent layout.
 * - Desktop: left nav (w-56) + content pane
 * - Mobile: top tab bar
 * Future nav items just extend `settingsNav`.
 */
export function SettingsLayout() {
  return (
    <SideNavLayout
      eyebrow="· settings"
      title="设置"
      icon={<Settings2 size={18} strokeWidth={1.75} />}
      navAriaLabel="设置导航"
      items={settingsNav.map((item) => ({ ...item, end: true }))}
    >
      <Outlet />
    </SideNavLayout>
  );
}
