import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { listModels, modelsQueryKey } from "../text-to-image/api";
import type { ModelCapability } from "../../lib/types";
import { useAuthStore } from "./store";

/**
 * 当前用户「能用哪些能力类型」（图片 / 视频 / 数字人 / 语音）的集合（F7 + TTS）。
 *
 * 真源是 `GET /api/v1/models`（后端已按团队策略过滤、admin 旁路全集、无团队返空）。
 * 复用按当前用户隔离的模型列表缓存，与生成表单 / 发现筛选共缓存，不额外发请求。
 * 列表里 `capability` 字段镜像后端 `derive_capability`（t2v+i2v 已并归 "video"，spec ADR-5），
 * 这里只做去重收集——AppShell 据此显隐四个生成入口（无对应能力则入口消失）。
 *
 * 未登录时返回空集（且不发请求），避免登录页 / 鉴权前渲染时误拉模型。
 */
export function useAvailableCapabilities(): ReadonlySet<ModelCapability> {
  const user = useAuthStore((s) => s.user);
  const { data } = useQuery({
    queryKey: modelsQueryKey(user),
    queryFn: listModels,
    enabled: !!user,
  });

  return useMemo(() => {
    const caps = new Set<ModelCapability>();
    if (!user) return caps; // 未登录：忽略任何残留缓存，四生成入口一律不渲染
    for (const m of data ?? []) {
      caps.add(m.capability);
    }
    return caps;
  }, [data, user]);
}
