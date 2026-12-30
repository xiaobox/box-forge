import { LayoutTemplate } from "lucide-react";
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
import { CANVAS_TITLE_MAX, codePointLength, nameProblem } from "../lib/nodeNames";
import type { CanvasTemplateDetail } from "../types";
import { TemplateChanged } from "./api";
import { useInstantiateTemplate } from "./useTemplates";

interface FormProps {
  detail: CanvasTemplateDetail;
  onDone: () => void;
  onChanged: (message: string) => void;
  create: ReturnType<typeof useInstantiateTemplate>;
}

/** 表单挂在弹窗内容里：关上即卸载，下次打开是新表单。业务项目默认沿用生成页记住的那个（与新建画布同一记忆，C3）。 */
function InstantiateForm({ detail, onDone, onChanged, create }: FormProps) {
  const { selectedProjectId, setSelectedProjectId } = useProjectContext();
  const [title, setTitle] = useState(detail.title);
  const [pickedProjectId, setPickedProjectId] = useState<string | null>(null);
  const projectId = pickedProjectId ?? selectedProjectId;
  const navigate = useNavigate();
  const problem = title.trim() ? nameProblem(title, CANVAS_TITLE_MAX) : null;
  const failure = create.isError && !(create.error instanceof TemplateChanged) ? userMessage(create.error, "没有创建成功，请稍后再试") : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (problem || create.isPending) return;
    create.mutate(
      { id: detail.id, body: { version: detail.version, title: title.trim() || null, project_id: projectId } },
      {
        onSuccess: (item) => {
          if (projectId) setSelectedProjectId(projectId);
          onDone();
          navigate(`/canvas/${item.id}`);
        },
        onError: (error) => {
          // 模版刚更新过：小窗关掉，预览弹窗已换成最新详情，由它说原因请用户再看一眼
          if (error instanceof TemplateChanged) {
            onDone();
            onChanged(error.message);
          }
        },
      },
    );
  }

  return (
    <form onSubmit={submit}>
      <ForgeDialogBody className="space-y-5">
        <ForgeDialogHeader
          icon={<LayoutTemplate size={18} strokeWidth={1.75} />}
          title="通过模版新建画布"
          description="新画布带上模版的流程、设置和输入素材，生成结果需要重新运行；业务项目之后也能在画布顶部修改。"
        />
        <fieldset disabled={create.isPending} className="space-y-5">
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
              placeholder={detail.title}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="mt-2"
            />
            {problem && <span className="mt-1 block text-2xs text-error">{problem}</span>}
          </label>
          <ProjectContextPicker value={projectId} onChange={setPickedProjectId} />
        </fieldset>
        {failure && <Alert variant="error">{failure}</Alert>}
        <ForgeDialogFooter>
          <Button type="button" variant="ghost" disabled={create.isPending} onClick={onDone}>
            取消
          </Button>
          <Button type="submit" variant="forge" loading={create.isPending} disabled={!!problem}>
            {create.isPending ? "正在准备画布与素材" : "创建"}
          </Button>
        </ForgeDialogFooter>
      </ForgeDialogBody>
    </form>
  );
}

interface Props {
  /** 要用的模版（预览弹窗里拿到的详情，带版本）；null = 关着。 */
  detail: CanvasTemplateDetail | null;
  onOpenChange: (open: boolean) => void;
  /** 模版刚更新过：把原因交给预览弹窗显示。 */
  onChanged: (message: string) => void;
}

/** 「通过模版新建画布」小窗（spec §7.1）：名称（默认模版名）+ 业务项目；与「新建画布」同样式；创建后进入新画布，不自动运行。 */
export function InstantiateDialog({ detail, onOpenChange, onChanged }: Props) {
  const create = useInstantiateTemplate();
  const done = () => {
    create.reset();
    onOpenChange(false);
  };
  const close = (open: boolean) => {
    if (create.isPending) return;
    if (open) onOpenChange(true);
    else done();
  };
  return (
    <ForgeDialogRoot open={detail !== null} onOpenChange={close}>
      <ForgeDialogContent size="sm" hideClose={create.isPending}>
        {detail && <InstantiateForm detail={detail} create={create} onDone={done} onChanged={onChanged} />}
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
