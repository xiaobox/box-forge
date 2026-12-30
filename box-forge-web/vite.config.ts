import { defineConfig } from "vitest/config";
import type { PluginOption } from "vite";
import react from "@vitejs/plugin-react";

const apiProxyTarget = process.env.VITE_API_PROXY_TARGET ?? "http://localhost:8000";
const appVersion = process.env.VITE_APP_VERSION ?? "dev";

function frontendVersionManifestPlugin(): PluginOption {
  return {
    name: "box-frontend-version-manifest",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "box-frontend-version.json",
        source: `${JSON.stringify({ version: appVersion, service: "box-forge-web" })}\n`,
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), frontendVersionManifestPlugin()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
      "/health": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
      // FastAPI swagger(首页「API 炉门」相对链接 /docs):docs 页会回拉同源 /openapi.json
      "/docs": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
      "/openapi.json": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
    },
  },
  build: {
    // 单 chunk 668 KB(205 KB gzip)被 vite 自己警告;route-level lazy + 显式
    // vendor 拆分后,首屏只下 shell + 当前 page chunk + 共享 vendor。
    //
    // 命名约定:vendor-* 命名让浏览器缓存按依赖更新粒度复用 ——
    // 升级 react 不会让 radix chunk 失效。
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          // xyflow 与它自带的依赖（zustand@4、d3-*、classcat）只在画布编辑页用；
          // 不排在前面会被下面的 zustand 规则并进首屏的 vendor-zustand
          if (/@xyflow|[\\/]d3-|[\\/]classcat[\\/]|zustand@4/.test(id)) return "vendor-xyflow";
          if (id.includes("@radix-ui")) return "vendor-radix";
          if (id.includes("@tanstack/react-query")) return "vendor-tanstack";
          if (id.includes("react-router")) return "vendor-router";
          if (id.includes("lucide-react")) return "vendor-lucide";
          if (
            id.includes("/react/") ||
            id.includes("/react-dom/") ||
            id.includes("/scheduler/")
          ) {
            return "vendor-react";
          }
          if (id.includes("zustand")) return "vendor-zustand";
          return undefined;
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test-setup.ts"],
    exclude: ["node_modules", "dist", "e2e"],
  },
});
