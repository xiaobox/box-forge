import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { listModels, modelsQueryKey } from "../../features/text-to-image/api";
import { useAuthStore } from "../../features/auth/store";
import type { ModelInfo } from "../../lib/types";

/**
 * 「视频编辑」入口模型：找第一个声明了 required 视频槽的 t2v/i2v entry（如
 * wan2.7-videoedit）——判定与 `deriveT2VModelPolicy` 的 `isEditModel`
 * （`video_input_slots.some(s => s.required)`）同源。
 *
 * 供「从作品出发编辑」两处按钮（AssetPreviewModal / DiscoverLightbox）与
 * useT2VForm 共同复用：F7 模型权限把整类关掉、或压根没有这类 entry 时，
 * `/api/v1/models` 里就没有它 —— 这里自然返回 null，调用方据此隐藏按钮 /
 * 跳过自动回填，不需要额外的权限判断。
 *
 * 复用 modelsQueryKey(user) 与生成表单 / 发现筛选共享缓存，不额外发请求。
 *
 * `preferredModelId`：`?editModel=` hint（源作品的模型）。命中「在我的列表里
 * 且是编辑模型」时优先返回它——gemini-omni 出的片继续用 gemini-omni 编（继续
 * 编辑链跨会话成立）；hint 缺失 / 被 F7 关闭 / 已下架 / 非编辑模型（veo 产物）
 * 时回落第一个编辑 entry，行为与无参调用完全一致。
 */
export function useVideoEditEntry(preferredModelId?: string): ModelInfo | null {
  const user = useAuthStore((s) => s.user);
  const { data } = useQuery({
    queryKey: modelsQueryKey(user),
    queryFn: listModels,
    enabled: !!user,
    staleTime: 30 * 60 * 1000,
  });

  return useMemo(() => {
    if (!user) return null;
    const isEdit = (m: ModelInfo) => (m.video_input_slots ?? []).some((s) => s.required);
    if (preferredModelId) {
      const preferred = (data ?? []).find(
        (m) => m.model_id === preferredModelId && isEdit(m),
      );
      if (preferred) return preferred;
    }
    for (const m of data ?? []) {
      if (isEdit(m)) return m;
    }
    return null;
  }, [data, user, preferredModelId]);
}
