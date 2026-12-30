import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { PromptForm } from "../components/PromptForm";
import { CanvasEmpty } from "../components/CanvasEmpty";
import { GenerationFeed } from "../../generation-feed/components/GenerationFeed";
import { GenerationWorkbench } from "../../../shared/generations/GenerationWorkbench";
import { useGenerationPage } from "../../../shared/generations/useGenerationPage";
import { GenerationAccessGate } from "../../../shared/components/GenerationAccessGate";

const examples = [
  "霓虹冷色赛博朋克街景，雨夜，氢气广告牌反光在湿地面，电影感",
  "中世纪铁匠工坊内景，炉火橘红，火星飞溅，沉重金属铁砧，光影对比强烈",
  "幼态龙概念稿，正侧立绘，水彩底色，铅笔轮廓，工作室设定集风格",
  "16-bit 像素风 RPG 商人 NPC 立绘，绿色斗篷，棕褐背景，复古 JRPG 调色",
];

const IMAGE_KINDS = ["text_to_image"] as const;

export function T2IPage() {
  const [exampleSeed, setExampleSeed] = useState<string | null>(null);
  const page = useGenerationPage({ kinds: IMAGE_KINDS });

  return (
    <GenerationAccessGate capability="image">
      <GenerationWorkbench
        header={{
          icon: <ImageIcon size={18} strokeWidth={1.75} />,
          eyebrow: "· image generation",
          title: "图片生成",
          hint: <>通常 5–30 秒 · 可同时锻造 {page.capacity.limit} 炉</>,
          tone: "ember",
        }}
        form={
          <PromptForm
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
            kinds={IMAGE_KINDS}
            retryPath="/t2i"
            storageKey="box-forge-t2i-history-collapsed"
            focusId={page.focusId}
            onEmptySlotClick={page.requestPromptFocus}
            emptyState={
              <CanvasEmpty kind="image" variant="compact" examples={examples} onPickExample={setExampleSeed} />
            }
          />
        }
      />
    </GenerationAccessGate>
  );
}
