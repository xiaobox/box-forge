import { Workflow } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  Button,
  ForgeDialogBody,
  ForgeDialogContent,
  ForgeDialogFooter,
  ForgeDialogHeader,
  ForgeDialogRoot,
  Input,
} from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { userMessage } from "../../../lib/userMessage";
import { ProjectContextPicker, useProjectContext } from "../../shared/project-context";
import { useCreateCanvas } from "../hooks/useCanvasMutations";
import { CANVAS_TITLE_MAX, codePointLength, nameProblem } from "../lib/nodeNames";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * 表单挂在弹窗内容里：弹窗关上时内容卸载，下次打开自然是空表单（不靠 effect 重置）。
 * 业务项目默认沿用生成页记住的那个（列表到达后会校准到有效项目，不打断正在输入的名称）。
 */
function CreateCanvasForm({ onDone }: { onDone: () => void }) {
  const { selectedProjectId, setSelectedProjectId } = useProjectContext();
  const [title, setTitle] = useState("");
  const [pickedProjectId, setPickedProjectId] = useState<string | null>(null);
  const projectId = pickedProjectId ?? selectedProjectId;
  const create = useCreateCanvas();
  const navigate = useNavigate();
  const problem = title.trim() ? nameProblem(title, CANVAS_TITLE_MAX) : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (problem) return;
    create.mutate(
      { title: title.trim() || undefined, project_id: projectId },
      {
        onSuccess: (doc) => {
          if (projectId) setSelectedProjectId(projectId);
          onDone();
          navigate(`/canvas/${doc.id}`);
        },
      },
    );
  }

  return (
    <form onSubmit={submit}>
      <ForgeDialogBody className="space-y-5">
        <ForgeDialogHeader
          icon={<Workflow size={18} strokeWidth={1.75} />}
          title="新建画布"
          description="选一个业务项目，画布里的生成都会归到这个项目；之后可以在画布顶部修改。"
        />
        <label className="block">
          <span className="flex items-center justify-between text-xs font-medium text-fg-subtle">
            名称
            <span className={cx("tabular text-2xs", problem && "text-error")}>
              {codePointLength(title.trim())}/{CANVAS_TITLE_MAX}
            </span>
          </span>
          <Input
            compact
            autoFocus
            aria-label="画布名称"
            aria-invalid={!!problem}
            placeholder="未命名画布"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-2"
          />
          {problem && <span className="mt-1 block text-2xs text-error">{problem}</span>}
        </label>
        <ProjectContextPicker value={projectId} onChange={setPickedProjectId} />
        {create.isError && <Alert variant="error">{userMessage(create.error, "没有创建成功，请稍后再试")}</Alert>}
        <ForgeDialogFooter>
          <Button type="button" variant="ghost" onClick={onDone}>
            取消
          </Button>
          <Button type="submit" variant="forge" loading={create.isPending} disabled={!!problem || create.isPending}>
            创建
          </Button>
        </ForgeDialogFooter>
      </ForgeDialogBody>
    </form>
  );
}

/** 新建画布：名称可留空（默认「未命名画布」），业务项目必选（spec C3）。 */
export function CreateCanvasDialog({ open, onOpenChange }: Props) {
  return (
    <ForgeDialogRoot open={open} onOpenChange={onOpenChange}>
      <ForgeDialogContent size="sm">
        <CreateCanvasForm onDone={() => onOpenChange(false)} />
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
