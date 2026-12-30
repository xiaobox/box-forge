import { lazy } from "react";
import { createBrowserRouter, Navigate } from "react-router-dom";
import { AppShell } from "./shared/components/AppShell";
import { ProtectedRoute } from "./shared/components/ProtectedRoute";

// 路由级 code-splitting:每个 page 一个独立 chunk。
// vite.config.ts 已配 manualChunks 把 react/radix/tanstack/lucide 切成独立 vendor chunk,
// 这样首屏只下载 shell + 当前路由的 page chunk + 共享 vendor。
//
// 不 lazy LoginPage / CallbackPage:它们必出现在未登录冷启路径上,lazy 会多一段 waterfall;
// 打包后两个加起来只占几 KB,留进 index 没成本。
import {
  AdminRoute,
  AdminIndexRedirect,
  RequireAdminModule,
  RequireCanvasAdmin,
  LegacyCanvasTemplatesRedirect,
} from "./features/admin/AdminRoute";
import { CallbackPage } from "./features/auth/pages/CallbackPage";
import { LoginPage } from "./features/auth/pages/LoginPage";
import { CanvasAccessGate } from "./features/canvas/access/CanvasAccessGate";

const HomePage = lazy(() =>
  import("./pages/HomePage").then((m) => ({ default: m.HomePage })),
);
const DiscoverPage = lazy(() =>
  import("./features/discover/pages/DiscoverPage").then((m) => ({
    default: m.DiscoverPage,
  })),
);
const LibraryPage = lazy(() =>
  import("./features/library/pages/LibraryPage").then((m) => ({
    default: m.LibraryPage,
  })),
);
const T2IPage = lazy(() =>
  import("./features/text-to-image/pages/T2IPage").then((m) => ({
    default: m.T2IPage,
  })),
);
const T2VPage = lazy(() =>
  import("./features/text-to-video/pages/T2VPage").then((m) => ({
    default: m.T2VPage,
  })),
);
const AvatarPage = lazy(() =>
  import("./features/digital-human/pages/AvatarPage").then((m) => ({
    default: m.AvatarPage,
  })),
);
const TtsPage = lazy(() =>
  import("./features/text-to-speech/components/TtsPage").then((m) => ({
    default: m.TtsPage,
  })),
);
const SettingsLayout = lazy(() =>
  import("./features/settings/SettingsLayout").then((m) => ({
    default: m.SettingsLayout,
  })),
);
const ApiTokensPage = lazy(() =>
  import("./features/api-tokens/pages/ApiTokensPage").then((m) => ({
    default: m.ApiTokensPage,
  })),
);
const FavoritesPage = lazy(() =>
  import("./features/favorites/pages/FavoritesPage").then((m) => ({
    default: m.FavoritesPage,
  })),
);
// 画布：xyflow 只在编辑页用（vendor-xyflow 单独分包），首页与侧栏也按需加载，不进首屏。
const CanvasShell = lazy(() =>
  import("./features/canvas/home/CanvasShell").then((m) => ({ default: m.CanvasShell })),
);
const CanvasHomePage = lazy(() =>
  import("./features/canvas/home/CanvasHomePage").then((m) => ({ default: m.CanvasHomePage })),
);
const CanvasEditorPage = lazy(() =>
  import("./features/canvas/editor/CanvasEditorPage").then((m) => ({ default: m.CanvasEditorPage })),
);
const NodeRunRedirectPage = lazy(() =>
  import("./features/canvas/editor/NodeRunRedirectPage").then((m) => ({ default: m.NodeRunRedirectPage })),
);
const AdminShell = lazy(() =>
  import("./features/admin/AdminShell").then((m) => ({ default: m.AdminShell })),
);
const ToolkitShell = lazy(() =>
  import("./features/toolkit/ToolkitShell").then((m) => ({ default: m.ToolkitShell })),
);
const SpriteExtractorPage = lazy(() =>
  import("./features/toolkit/pages/SpriteExtractorPage").then((m) => ({ default: m.SpriteExtractorPage })),
);
const AdminProjectsPage = lazy(() =>
  import("./features/admin/pages/AdminProjectsPage").then((m) => ({ default: m.AdminProjectsPage })),
);
const AdminUsersPage = lazy(() =>
  import("./features/admin/pages/AdminUsersPage").then((m) => ({ default: m.AdminUsersPage })),
);
const AdminTeamsPage = lazy(() =>
  import("./features/admin/pages/AdminTeamsPage").then((m) => ({ default: m.AdminTeamsPage })),
);
const AdminModelPolicyPage = lazy(() =>
  import("./features/admin/pages/AdminModelPolicyPage").then((m) => ({ default: m.AdminModelPolicyPage })),
);
const AdminUsagePage = lazy(() =>
  import("./features/admin/pages/AdminUsagePage").then((m) => ({ default: m.AdminUsagePage })),
);
const UserWorksPage = lazy(() =>
  import("./features/admin/usage/UserWorksPage").then((m) => ({ default: m.UserWorksPage })),
);
const AdminCanvasTemplatesPage = lazy(() =>
  import("./features/admin/canvas-templates/AdminCanvasTemplatesPage").then((m) => ({
    default: m.AdminCanvasTemplatesPage,
  })),
);
const FeatureManagementPage = lazy(() =>
  import("./features/admin/features/FeatureManagementPage").then(m => ({ default: m.FeatureManagementPage })),
);
const FeatureDetailLayout = lazy(() =>
  import("./features/admin/features/FeatureDetailLayout").then(m => ({ default: m.FeatureDetailLayout })),
);
const FeatureAccessPage = lazy(() =>
  import("./features/admin/features/FeatureAccessPage").then(m => ({ default: m.FeatureAccessPage })),
);
const AdminReadonlyCanvasPage = lazy(() =>
  import("./features/canvas/editor/AdminReadonlyCanvasPage").then((m) => ({ default: m.AdminReadonlyCanvasPage })),
);
const TemplateEditorPage = lazy(() =>
  import("./features/canvas/templates/editor/TemplateEditorPage").then((m) => ({ default: m.TemplateEditorPage })),
);

export const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  { path: "/callback", element: <CallbackPage /> },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: "/", element: <HomePage /> },
          { path: "/discover", element: <DiscoverPage /> },
          { path: "/t2i", element: <T2IPage /> },
          { path: "/t2v", element: <T2VPage /> },
          { path: "/avatar", element: <AvatarPage /> },
          { path: "/tts", element: <TtsPage /> },
          { path: "/library", element: <LibraryPage /> },
          { path: "/favorites", element: <FavoritesPage /> },
          // 模版编辑器（第 4 批 4b）：登录后即可进入，不在画布试点闸门下（管理员维护不过试点准入，E1）；服务端校验维护权
          { path: "/canvas-templates/:templateId/edit", element: <TemplateEditorPage /> },
          {
            element: <CanvasAccessGate />,
            children: [
              {
                path: "/canvas",
                element: <CanvasShell />,
                children: [
                  { index: true, element: <CanvasHomePage /> },
                  { path: "node-runs/:nodeRunId", element: <NodeRunRedirectPage /> },
                  { path: ":canvasId", element: <CanvasEditorPage /> },
                ],
              },
            ],
          },
          {
            path: "/settings",
            element: <SettingsLayout />,
            children: [
              // Default redirect from /settings → /settings/api-tokens
              { index: true, element: <Navigate to="api-tokens" replace /> },
              { path: "api-tokens", element: <ApiTokensPage /> },
            ],
          },
          {
            path: "/toolkit",
            element: <ToolkitShell />,
            children: [
              { index: true, element: <Navigate to="sprite" replace /> },
              { path: "sprite", element: <SpriteExtractorPage /> },
            ],
          },
          {
            element: <AdminRoute />,
            children: [
              {
                path: "/admin",
                element: <AdminShell />,
                children: [
                  { index: true, element: <AdminIndexRedirect /> },
                  {
                    path: "projects",
                    element: (
                      <RequireAdminModule minRole="system_admin">
                        <AdminProjectsPage />
                      </RequireAdminModule>
                    ),
                  },
                  {
                    path: "users",
                    element: (
                      <RequireAdminModule minRole="system_admin">
                        <AdminUsersPage />
                      </RequireAdminModule>
                    ),
                  },
                  { path: "teams", element: <AdminTeamsPage /> },
                  { path: "model-policy", element: <AdminModelPolicyPage /> },
                  { path: "usage", element: <AdminUsagePage /> },
                  { path: "features", element: <FeatureManagementPage /> },
                  {
                    path: "features/:featureKey",
                    element: <FeatureDetailLayout />,
                    children: [{ path: "access", element: <FeatureAccessPage /> }],
                  },
                  {
                    path: "features/canvas",
                    element: <FeatureDetailLayout featureKey="canvas" />,
                    children: [{ path: "templates", element: <RequireCanvasAdmin><AdminCanvasTemplatesPage embedded /></RequireCanvasAdmin> }],
                  },
                  { path: "canvas-templates", element: <LegacyCanvasTemplatesRedirect /> },
                ],
              },
              // 用户作品页走 Library 式全幅画廊：仍在 AdminRoute 保护 + AppShell 顶栏内，
              // 但不嵌进 AdminShell 的侧栏内容卡（自带「返回使用统计」导航）。
              { path: "/admin/usage/users/:userId", element: <UserWorksPage /> },
              // 管理员只读查看他人画布（第 4 批 4b）：管理中心闸门下、不在画布试点闸门下，全幅、不套侧栏
              { path: "/admin/canvases/:canvasId", element: <AdminReadonlyCanvasPage /> },
            ],
          },
        ],
      },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
]);
