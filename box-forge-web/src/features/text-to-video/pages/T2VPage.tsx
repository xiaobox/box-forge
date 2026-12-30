import { useState } from "react";
import { Film } from "lucide-react";
import { VideoPromptForm } from "../components/PromptForm";
import { CanvasEmpty } from "../../text-to-image/components/CanvasEmpty";
import { GenerationFeed } from "../../generation-feed/components/GenerationFeed";
import { T2V_HISTORY_COLLAPSED_STORAGE_KEY } from "../../generation-feed/hooks/useCollapsedDays";
import { GenerationWorkbench } from "../../../shared/generations/GenerationWorkbench";
import { useGenerationPage } from "../../../shared/generations/useGenerationPage";
import { GenerationAccessGate } from "../../../shared/components/GenerationAccessGate";

const examples = [
  "雪山日出，长焦镜头缓慢推进，云海翻涌，晨光金红，电影级稳定运镜",
  "霓虹巷道，雨夜，机车从远处驶来，水花四溅，赛博朋克色调，跟拍",
  "未来城市天际线，黄昏延时摄影，云朵快速漂移，建筑灯光渐次点亮",
  "古风茶馆窗景，纸灯笼摇曳，雨打窗棂，水墨写意，慢镜头，2.39:1",
];

/** 视频作品流口径 = t2v + i2v，不含数字人（与我的作品「视频桶」一致）。 */
const VIDEO_KINDS = ["text_to_video", "image_to_video"] as const;

export function T2VPage() {
  const [exampleSeed, setExampleSeed] = useState<string | null>(null);
  const page = useGenerationPage({ kinds: VIDEO_KINDS });

  return (
    <GenerationAccessGate capability="video">
      <GenerationWorkbench
        header={{
          icon: <Film size={18} strokeWidth={1.75} />,
          eyebrow: "· video generation",
          title: "视频生成",
          hint: <>异步任务 · 通常 1–3 分钟 · 可同时锻造 {page.capacity.limit} 炉</>,
        }}
        form={
          <VideoPromptForm
            onCreated={page.handleCreated}
            initialPrompt={exampleSeed ?? ""}
            capacityReached={page.capacity.atCapacity}
            inFlight={{ count: page.capacity.count, limit: page.capacity.limit }}
            restoreFromGenerationId={page.restoreFromGenerationId}
            focusPromptRequestKey={page.promptFocusKey}
          />
        }
        feed={
          <GenerationFeed
            kinds={VIDEO_KINDS}
            retryPath="/t2v"
            storageKey={T2V_HISTORY_COLLAPSED_STORAGE_KEY}
            focusId={page.focusId}
            onEmptySlotClick={page.requestPromptFocus}
            emptyState={
              <CanvasEmpty kind="video" variant="compact" examples={examples} onPickExample={setExampleSeed} />
            }
          />
        }
      />
    </GenerationAccessGate>
  );
}
