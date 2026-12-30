import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getGeneration } from "../../features/text-to-image/api";
import { QUERY_KEYS } from "../../lib/queryKeys";
import type { Generation, GenerationKind } from "../../lib/types";
import { prependToFeed, registerInFlightGeneration, useInFlightCapacity } from "./inFlight";
import type { InFlightCapacity } from "./inFlight";
import { generationProgressPath } from "./routes";

export interface UseGenerationPageOptions {
  /** 本页作品流 kind（决定 ?g= 指向别的 kind 时重定向）。调用方传模块级 `as const` 数组，身份稳定。 */
  kinds: readonly GenerationKind[];
}

export interface UseGenerationPageResult {
  /** URL ?g=，作品流定位锚点。 */
  focusId: string | null;
  capacity: InFlightCapacity;
  /** 提交成功：登记在途缓存 + 前插 feed + 写 ?g=（replace）+ 记 selfCreated。 */
  handleCreated: (g: Generation) => void;
  /** 外部来的 ?g= 才回填表单（自建不回填）。 */
  restoreFromGenerationId: string | undefined;
  promptFocusKey: number;
  /** 点炉台空炉位 = 「再开一单」：把光标送回提示词框。 */
  requestPromptFocus: () => void;
}

/** 生成页页级状态（四页共用）：?g= 定位 / 在途容量 / 提交后登记 / 深链回填 / 提示词聚焦。 */
export function useGenerationPage({ kinds }: UseGenerationPageOptions): UseGenerationPageResult {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const generationId = searchParams.get("g");
  const capacity = useInFlightCapacity();
  // 点炉台空炉位 = 「再开一单」：把光标送回提示词框（递增的 key，同一动作可反复触发）。
  const [promptFocusKey, setPromptFocusKey] = useState(0);

  // ?g= 指向不属本页 kind 的任务（通知 / 深链拼错页）时跳去它该在的页——既有行为保留。
  const restoredQuery = useQuery({
    queryKey: [...QUERY_KEYS.generationDetail.key, generationId],
    queryFn: () => getGeneration(generationId!),
    enabled: Boolean(generationId),
  });
  useEffect(() => {
    const g = restoredQuery.data;
    if (g && !kinds.includes(g.kind)) {
      navigate(generationProgressPath(g), { replace: true });
    }
  }, [kinds, navigate, restoredQuery.data]);

  // 本会话自己提交出来的 id。提交后 URL 写 ?g=<新 id> 是给刷新 / 分享用的定位锚点，
  // 但 useReuseCommandFromUrl 会把「新出现的 ?g=」当成 restore 指令，200–500ms 后拿详情
  // 回填 prompt / params / 参考图 —— CTA 不再锁死之后，用户此刻很可能正在改下一炉的输入，
  // 回填等于把手上的编辑抢走。所以只有外部来的 ?g=（火焰「查看」/ 通知点击 / 刷新深链）
  // 才触发回填，自己刚创建的不触发。
  // 用 state 而非 ref：react-hooks/refs 禁止渲染期读 ref。两次 setState 在同一个事件处理器里
  // 批处理，登记与 ?g= 落 URL 同一帧生效，中间不会漏出一帧「未登记的自建 id」。
  const [selfCreatedIds, setSelfCreatedIds] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  );

  const handleCreated = useCallback(
    (g: Generation) => {
      setSelfCreatedIds((prev) => new Set(prev).add(g.id));
      registerInFlightGeneration(queryClient, g);
      prependToFeed(queryClient, g);
      setSearchParams({ g: g.id }, { replace: true });
    },
    [queryClient, setSearchParams],
  );
  const restoreFromGenerationId =
    generationId && !selfCreatedIds.has(generationId) ? generationId : undefined;

  const requestPromptFocus = useCallback(() => setPromptFocusKey((k) => k + 1), [setPromptFocusKey]);

  return {
    focusId: generationId,
    capacity,
    handleCreated,
    restoreFromGenerationId,
    promptFocusKey,
    requestPromptFocus,
  };
}
