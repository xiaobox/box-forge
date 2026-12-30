import { useCallback, useState } from "react";
import { UserRound } from "lucide-react";
import { AvatarPromptForm } from "../components/AvatarPromptForm";
import { AvatarCanvasEmpty } from "../components/AvatarCanvasEmpty";
import { GenerationFeed } from "../../generation-feed/components/GenerationFeed";
import { GenerationWorkbench } from "../../../shared/generations/GenerationWorkbench";
import { useGenerationPage } from "../../../shared/generations/useGenerationPage";
import { GenerationAccessGate } from "../../../shared/components/GenerationAccessGate";
import { useReuseCommandFromUrl } from "../../reuse-generation/useReuseCommandFromUrl";

const AVATAR_KINDS = ["digital_human"] as const;

/** /avatar 数字人页：左表单列 + 右本人作品流（炉台 + 按天折叠的出炉记录）。 */
export function AvatarPage() {
  const [examplePrompt, setExamplePrompt] = useState<{
    text: string;
    requestKey: number;
  } | null>(null);
  const page = useGenerationPage({ kinds: AVATAR_KINDS });
  // 复用命令留在页级（表单 API 不动）：只有外部来的 ?g=（深链 / 通知 / 火焰「查看」）才回填，
  // 自己刚提交写进 URL 的 ?g= 已被 useGenerationPage 过滤掉，不会把手上正在改的下一炉抢走。
  const reuseCommand = useReuseCommandFromUrl(page.restoreFromGenerationId);

  const handleSelectExamplePrompt = useCallback((text: string) => {
    setExamplePrompt((prev) => ({
      text,
      requestKey: (prev?.requestKey ?? 0) + 1,
    }));
  }, []);

  return (
    <GenerationAccessGate capability="digital_human">
      <GenerationWorkbench
        header={{
          icon: <UserRound size={18} strokeWidth={1.75} />,
          eyebrow: "· digital human",
          title: "数字人",
          hint: <>形象 + 声音 · 通常 1–3 分钟 · 可同时锻造 {page.capacity.limit} 炉</>,
        }}
        form={
          <AvatarPromptForm
            onCreated={page.handleCreated}
            capacityReached={page.capacity.atCapacity}
            inFlight={{ count: page.capacity.count, limit: page.capacity.limit }}
            focusPromptRequestKey={page.promptFocusKey}
            externalPrompt={examplePrompt?.text}
            externalPromptKey={examplePrompt?.requestKey}
            reuseFromGenerationId={reuseCommand.id}
            reuseRequestKey={reuseCommand.key}
          />
        }
        feed={
          <GenerationFeed
            kinds={AVATAR_KINDS}
            retryPath="/avatar"
            storageKey="box-forge-avatar-history-collapsed"
            focusId={page.focusId}
            onEmptySlotClick={page.requestPromptFocus}
            emptyState={
              <AvatarCanvasEmpty variant="compact" onSelectExample={handleSelectExamplePrompt} />
            }
          />
        }
      />
    </GenerationAccessGate>
  );
}
