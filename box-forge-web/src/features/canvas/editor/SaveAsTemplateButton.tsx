import { LayoutTemplate } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../shared/components/forge";
import { Hint } from "../components/Hint";
import { useCanvasDocStore, useCanvasDocument } from "../store/useCanvasDocument";
import { PublishTemplateDialog } from "../templates/PublishTemplateDialog";
import type { TemplatePublishResult } from "../types";
import { useCanvasEditor, useCanvasUiStore } from "./CanvasEditorContext";

function publishedNote(result: TemplatePublishResult): string {
  return result.created ? `已发布到模版库：「${result.title}」` : `已更新模版「${result.title}」`;
}

/**
 * 顶栏「保存为模版」（spec §5.1，anvil）：画布上没有节点时置灰并说明；点了先等本地改动全部存上（与「生成此节点」同一做法），
 * 没存上就说原因、不打开弹窗。运行中也能发布（取的是此刻的文档与此刻已有的结果）。只读查看不挂（顶栏不渲染编辑区）。
 */
export function SaveAsTemplateButton() {
  const { canvasId } = useCanvasEditor();
  const store = useCanvasDocStore();
  const ui = useCanvasUiStore();
  const hasNodes = useCanvasDocument((s) => Object.keys(s.snapshot.nodes).length > 0);
  const [waiting, setWaiting] = useState(false);
  const [open, setOpen] = useState(false);
  const start = async () => {
    setWaiting(true);
    const saved = await store.getState().whenSaved();
    setWaiting(false);
    if (saved) setOpen(true);
    else ui.getState().showHint("还有修改没保存上，等保存好再发布");
  };
  return (
    <>
      <Hint side="bottom" label={hasNodes ? "把这张画布的流程发布到模版库，大家都能用它新建画布" : "画布上还没有节点"}>
        <span className="inline-flex">
          <Button
            variant="anvil"
            size="sm"
            disabled={!hasNodes}
            loading={waiting}
            iconLeft={<LayoutTemplate size={14} strokeWidth={1.85} />}
            onClick={() => void start()}
          >
            保存为模版
          </Button>
        </span>
      </Hint>
      <PublishTemplateDialog
        canvasId={canvasId}
        open={open}
        onOpenChange={setOpen}
        onPublished={(result) => ui.getState().showHint(publishedNote(result))}
      />
    </>
  );
}
