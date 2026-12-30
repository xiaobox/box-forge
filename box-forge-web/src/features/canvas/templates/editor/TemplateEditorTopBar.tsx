import { Save } from "lucide-react";
import { useId } from "react";
import { Badge, Button, Input } from "../../../../shared/components/forge";
import { Hint } from "../../components/Hint";
import { HistoryButtons } from "../../editor/CanvasTopBar";

interface Props {
  title: string;
  onTitleChange: (title: string) => void;
  nameError: string | null;
  /** 画布上还有没有节点：删光了不能保存（服务端同样拒，「模版里至少要有一个节点」）。 */
  hasNodes: boolean;
  dirty: boolean;
  saving: boolean;
  justSaved: boolean;
  onCancel: () => void;
  onSave: () => void;
}

/** 模版编辑器顶栏（spec §9 / §12）：「编辑模版」标记（warning）+ 名称框 + 未保存提示 + 撤销重做 + 取消 + 保存模版。
 *  没有自动保存状态、业务项目、运行全部、保存为模版。 */
export function TemplateEditorTopBar({
  title,
  onTitleChange,
  nameError,
  hasNodes,
  dirty,
  saving,
  justSaved,
  onCancel,
  onSave,
}: Props) {
  const nameId = useId();
  const errorId = `${nameId}-error`;
  const saveButton = (
    <Button
      variant="anvil"
      size="sm"
      loading={saving}
      disabled={nameError !== null || !hasNodes}
      iconLeft={<Save size={14} />}
      onClick={onSave}
    >
      {saving ? "保存中…" : "保存模版"}
    </Button>
  );
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-bg px-3">
      <Badge variant="warning">编辑模版</Badge>
      <div className="flex min-w-0 items-center gap-2">
        <label htmlFor={nameId} className="sr-only">
          模版名称
        </label>
        <Input
          id={nameId}
          dense
          value={title}
          readOnly={saving}
          onChange={(event) => onTitleChange(event.target.value)}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? errorId : undefined}
          className="w-72 font-medium"
        />
        {nameError && (
          <span id={errorId} role="alert" className="text-2xs text-error">
            {nameError}
          </span>
        )}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {dirty ? (
          <span role="status" className="text-xs text-fg-subtle">
            有未保存的修改
          </span>
        ) : justSaved ? (
          <span role="status" className="text-xs text-success">
            已保存
          </span>
        ) : null}
        <span aria-hidden className="h-5 w-px bg-border" />
        <HistoryButtons disabled={saving} />
        <span aria-hidden className="h-5 w-px bg-border" />
        <Button variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
          取消
        </Button>
        {hasNodes ? (
          saveButton
        ) : (
          // 置灰并说明，与编辑页「画布上还没有节点」时的「保存为模版」同一做法
          <Hint side="bottom" label="模版里至少要有一个节点">
            <span className="inline-flex">{saveButton}</span>
          </Hint>
        )}
      </div>
    </header>
  );
}
