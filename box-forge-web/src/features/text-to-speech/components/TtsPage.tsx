import { useState } from "react";
import { AudioLines } from "lucide-react";
import { TtsPromptForm } from "./TtsPromptForm";
import { TtsCanvasEmpty } from "./TtsCanvasEmpty";
import { GenerationFeed } from "../../generation-feed/components/GenerationFeed";
import { GenerationWorkbench } from "../../../shared/generations/GenerationWorkbench";
import { useGenerationPage } from "../../../shared/generations/useGenerationPage";
import { GenerationAccessGate } from "../../../shared/components/GenerationAccessGate";

const TTS_KINDS = ["text_to_speech"] as const;

/** /tts 语音生成页：左表单列 + 右本人作品流（炉台 + 按天折叠的出炉记录）。 */
export function TtsPage() {
  const [exampleSeed, setExampleSeed] = useState<string | null>(null);
  const page = useGenerationPage({ kinds: TTS_KINDS });

  return (
    <GenerationAccessGate capability="audio">
      <GenerationWorkbench
        header={{
          icon: <AudioLines size={18} strokeWidth={1.75} />,
          eyebrow: "· text to speech",
          title: "语音生成",
          hint: <>通常几秒到几十秒 · 可同时锻造 {page.capacity.limit} 炉</>,
        }}
        form={
          <TtsPromptForm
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
            kinds={TTS_KINDS}
            retryPath="/tts"
            storageKey="box-forge-tts-history-collapsed"
            focusId={page.focusId}
            onEmptySlotClick={page.requestPromptFocus}
            emptyState={<TtsCanvasEmpty variant="compact" onPickExample={setExampleSeed} />}
          />
        }
      />
    </GenerationAccessGate>
  );
}
