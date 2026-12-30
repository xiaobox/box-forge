import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { subscribeNotificationStream } from "../../../shared/notifications/sseClient";
import type { RawNotificationEvent } from "../../../shared/notifications/types";
import { DISCOVER_STATS_QUERY_KEY } from "../queryKeys";
import type { DiscoverStats } from "../types";

type DiscoverCategory = "image" | "video" | "digital_human";

/** Discover 频道独有的 SSE 事件（不流经 user/notifications 通道）。 */
interface DiscoverEvent {
  type: "asset_added" | "asset_removed";
  payload: { category: DiscoverCategory; model_id?: string };
}

/**
 * 订阅全员 /api/v1/sse/discover/events,事件来时:
 * 1) 乐观更新 stats query cache（让 AnimatedNumber 立即开始动画）
 *    - category 维度计数 ±1（image/video/digital_human）
 *    - 若 payload 带 model_id,在 models[] 同步:
 *      命中 (model_id, category) → count ±1 (count→0 保留行,sticky chip 见 spec §4.4)
 *      新 model_id 且 delta>0 → push 新行 {model_id, kind:category, count:1}
 *      新 model_id 且 delta<0 → 忽略(不会发生,但兜底)
 * 2) 后台 invalidateQueries 二次校准（防多 tab / 多 worker 时序漂移）—— 高频事件
 *    （如批量删除/连续生成）改 2.5s trailing debounce,避免每条事件都触发一次
 *    真实请求;debounce 期内乐观更新(1)仍逐条即时生效,只是校准请求本身合并。
 *
 * 仅 DiscoverPage 挂载时订阅，unmount 自动 abort。
 */
export function useDiscoverLiveStats(): void {
  const qc = useQueryClient();
  const invalidateTimerRef = useRef<number | null>(null);

  const scheduleCalibration = useCallback(() => {
    if (invalidateTimerRef.current !== null) {
      window.clearTimeout(invalidateTimerRef.current);
    }
    invalidateTimerRef.current = window.setTimeout(() => {
      invalidateTimerRef.current = null;
      void qc.invalidateQueries({ queryKey: DISCOVER_STATS_QUERY_KEY });
    }, 2_500);
  }, [qc]);

  useEffect(() => {
    return () => {
      if (invalidateTimerRef.current !== null) {
        window.clearTimeout(invalidateTimerRef.current);
        invalidateTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const ac = new AbortController();

    void subscribeNotificationStream({
      url: "/api/v1/sse/discover/events",
      signal: ac.signal,
      onEvent: (event: RawNotificationEvent) => {
        // discover 频道只发 asset_added / asset_removed；转成本地类型后处理
        const ev = event as unknown as DiscoverEvent;
        if (ev.type !== "asset_added" && ev.type !== "asset_removed") return;
        const cat = ev.payload?.category;
        if (cat !== "image" && cat !== "video" && cat !== "digital_human") return;
        const delta = ev.type === "asset_added" ? 1 : -1;
        const evModelId = ev.payload.model_id;

        qc.setQueryData<DiscoverStats>(DISCOVER_STATS_QUERY_KEY, (prev) => {
          if (!prev) return prev;
          const next: DiscoverStats = {
            ...prev,
            models: prev.models.map((m) => ({ ...m })),
          };
          if (cat === "image") next.image_count += delta;
          else if (cat === "digital_human") next.digital_human_count += delta;
          else next.video_count += delta;
          next.total += delta;

          if (evModelId) {
            const idx = next.models.findIndex(
              (m) => m.model_id === evModelId && m.kind === cat,
            );
            if (idx >= 0) {
              next.models[idx] = {
                ...next.models[idx],
                count: next.models[idx].count + delta,
              };
            } else if (delta > 0) {
              next.models.push({
                model_id: evModelId,
                kind: cat,
                count: 1,
              });
            }
            // delta<0 且未命中:忽略(不应发生)
            // count→0 的行保留(spec §4.4 sticky chip)
          }
          return next;
        });
        scheduleCalibration();
      },
    });

    return () => ac.abort();
  }, [qc, scheduleCalibration]);
}
