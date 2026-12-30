import { LayoutTemplate } from "lucide-react";
import { useRef, useState } from "react";
import { Button, ForgeDialogContent, ForgeDialogHeader, ForgeDialogRoot } from "../../../shared/components/forge";
import { TemplateBrowser } from "./TemplateBrowser";
import { TemplatePreviewDialog } from "./TemplatePreviewDialog";
import { useApplyTemplateFlow } from "./useApplyTemplateFlow";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * 空白画布「应用模版」（spec §7.1、§12）：搜索 + 全部 / 我的 + 卡片 → 预览 →「应用到这张画布」（anvil，画布内不用 forge）。
 * 预览弹窗与选择器并列（两层模态，Esc 先关上层）。应用成功或画布已经有内容时两层一起关。
 */
export function TemplatePickerDialog({ open, onOpenChange }: Props) {
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewExample, setPreviewExample] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const flow = useApplyTemplateFlow(() => {
    setPreviewId(null);
    onOpenChange(false);
  });
  return (
    <>
      <ForgeDialogRoot open={open} onOpenChange={(next) => { if (!flow.pending) onOpenChange(next); }}>
        <ForgeDialogContent size="xl" hideClose={flow.pending} className="flex h-[85vh] flex-col">
          <div className="shrink-0 px-6 pb-4 pr-16 pt-6">
            <ForgeDialogHeader
              icon={<LayoutTemplate size={18} strokeWidth={1.75} />}
              title="应用模版"
              description="选一个模版应用到这张空白画布：流程、设置和输入素材会带过来，生成结果需要重新运行。"
            />
          </div>
          <div ref={scrollRef} className="forge-scroll-thin min-h-0 flex-1 overflow-y-auto px-6 pb-6">
            <TemplateBrowser
              scrollRoot={scrollRef}
              onOpen={(item) => {
                flow.reset();
                setPreviewExample(item.is_example);
                setPreviewId(item.id);
              }}
            />
          </div>
        </ForgeDialogContent>
      </ForgeDialogRoot>
      <TemplatePreviewDialog
        templateId={previewId}
        isExample={previewExample}
        onOpenChange={(next) => {
          if (!next && !flow.pending) setPreviewId(null);
        }}
        busy={flow.pending}
        mode="apply"
        notice={flow.error}
        noticeTone={flow.errorTone}
        action={(detail) => (
          <Button variant="anvil" loading={flow.pending} onClick={() => void flow.run(detail)}>
            {flow.pending ? "正在准备画布与素材" : "应用到这张画布"}
          </Button>
        )}
      />
    </>
  );
}
