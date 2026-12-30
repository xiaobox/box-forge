import { useId, type ReactNode } from "react";
import { useCanvasEditor } from "../editor/CanvasEditorContext";
import type { GenerateNode } from "../lib/generateNodes";
import { promptPlaceholder } from "../lib/promptPlaceholder";
import { useCanvasDocStore } from "../store/useCanvasDocument";
import { TemplateExampleSection } from "../templates/editor/TemplateExampleSection";
import { PromptEditor } from "./PromptEditor";
import { ModelSection } from "./sections/ModelSection";
import { UpstreamSection } from "./sections/UpstreamSection";
import { VoiceTextSection } from "./sections/VoiceTextSection";

function Section({ title, first = false, children }: { title: string; first?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={first ? undefined : "border-t border-border pt-4"}>
      <h3 id={id} className="text-xs font-medium text-fg-subtle">
        {title}
      </h3>
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** 生成节点的就近浮层（spec §9.4）：上游与附件 → 提示词（语音为朗读正文）→ 模型与参数；运行栏由 NodeInspector 吸底挂。 */
export function GenerateInspector({ nodeId, node, readonly }: { nodeId: string; node: GenerateNode; readonly: boolean }) {
  const { templateEdit = false } = useCanvasEditor();
  const store = useCanvasDocStore();
  return (
    <div className="space-y-4">
      <Section title="上游与附件" first>
        <UpstreamSection nodeId={nodeId} node={node} readonly={readonly} />
      </Section>
      {node.type === "gen_voice" ? (
        <Section title="朗读正文">
          <VoiceTextSection nodeId={nodeId} node={node} readonly={readonly} />
        </Section>
      ) : (
        <Section title="提示词">
          <PromptEditor
            nodeId={nodeId}
            value={node.data.prompt}
            readonly={readonly}
            placeholder={promptPlaceholder(node.type, node.type === "gen_text" && node.data.ref_video != null)}
            onCommit={(value) =>
              store.getState().commit([{ op: "set", path: ["nodes", nodeId, "data", "prompt"], value }], { label: "修改提示词" })
            }
          />
        </Section>
      )}
      <Section title="模型与参数">
        <ModelSection nodeId={nodeId} node={node} readonly={readonly} />
      </Section>
      {templateEdit && <TemplateExampleSection nodeId={nodeId} />}
    </div>
  );
}
