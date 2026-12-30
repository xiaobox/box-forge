import { useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { useState, type FormEvent } from "react";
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
import { CANVAS_TITLE_MAX, codePointLength, nameProblem } from "../lib/nodeNames";
import type { TemplateRenameTarget } from "../types";
import { getTemplate, TemplateVersionConflict } from "./api";
import { isNotFound, templateDetailKey, useRenameTemplate } from "./useTemplates";

/** 刚被别人改过：弹窗已取到最新版本，作者再点保存即可——不照搬服务端「请刷新后再试」。琥珀提示，不算失败。 */
const VERSION_CONFLICT_NOTE = "这个模版刚被修改过，已换成最新的，请再保存一次";
/** 刚被别人改过，但取最新的也没成功（不是已删除）：再点保存会再撞一次、再取一次。 */
const REFRESH_FAILED_NOTE = "这个模版刚被修改过，但没能取到最新的，请稍后再试";

function RenameForm({ item, onDone }: { item: TemplateRenameTarget; onDone: () => void }) {
  // 列表项带版本（C34）：直接用它；只有撞上「刚被修改过」才取一次详情拿最新的名称与版本
  const qc = useQueryClient();
  const rename = useRenameTemplate();
  const [title, setTitle] = useState(item.title);
  // 服务端此刻的名称与版本：「名称没变直接关」按它比，冲突后别人已改了名，改回原名也照常保存
  const [latest, setLatest] = useState({ title: item.title, version: item.version });
  const [refreshing, setRefreshing] = useState(false);
  /** 冲突后取最新的没成功：已删除就说已删除，其他说没取到。 */
  const [refreshError, setRefreshError] = useState<unknown>(null);
  const problem = nameProblem(title, CANVAS_TITLE_MAX);
  const conflict = rename.error instanceof TemplateVersionConflict;
  // 「请再保存一次」（琥珀）：已就地换成最新的，再点一次即可；其他情况才是失败（红）
  const reconfirm = conflict && !refreshing && refreshError === null ? VERSION_CONFLICT_NOTE : null;
  let failure: string | null = null;
  if (conflict && refreshError !== null) {
    failure = isNotFound(refreshError) ? userMessage(refreshError, REFRESH_FAILED_NOTE) : REFRESH_FAILED_NOTE;
  } else if (rename.isError && !conflict) {
    failure = userMessage(rename.error, "没有保存成功，请稍后再试");
  }

  function refreshLatest() {
    setRefreshing(true);
    setRefreshError(null);
    qc.fetchQuery({ queryKey: templateDetailKey(item.id), queryFn: () => getTemplate(item.id), staleTime: 0 })
      .then((fresh) => setLatest({ title: fresh.title, version: fresh.version }))
      // 取不到：版本不动；再点保存会再撞一次冲突、再取一次
      .catch((error: unknown) => setRefreshError(error))
      .finally(() => setRefreshing(false));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (problem || refreshing || rename.isPending) return;
    const next = title.trim();
    if (next === latest.title) return onDone();
    rename.mutate(
      { id: item.id, title: next, version: latest.version },
      {
        onSuccess: onDone,
        onError: (error) => {
          if (error instanceof TemplateVersionConflict) refreshLatest();
        },
      },
    );
  }

  return (
    <form onSubmit={submit}>
      <ForgeDialogBody className="space-y-5">
        <ForgeDialogHeader icon={<Pencil size={18} strokeWidth={1.75} />} title="重命名模版" />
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
            aria-label="模版名称"
            aria-invalid={!!problem}
            value={title}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => {
              setTitle(event.target.value);
              if (rename.isError) rename.reset();
            }}
            className="mt-2"
          />
          {problem && <span className="mt-1 block text-2xs text-error">{problem}</span>}
        </label>
        {reconfirm && <Alert variant="warning">{reconfirm}</Alert>}
        {failure && <Alert variant="error">{failure}</Alert>}
        <ForgeDialogFooter>
          <Button type="button" variant="ghost" onClick={onDone}>
            取消
          </Button>
          <Button type="submit" variant="anvil" loading={rename.isPending} disabled={!!problem || refreshing}>
            保存
          </Button>
        </ForgeDialogFooter>
      </ForgeDialogBody>
    </form>
  );
}

/** 重命名模版（spec §8.4）：1–60 字；带列表项的版本；模版刚被修改过时取一次最新版本，说「已换成最新的，请再保存一次」。 */
export function RenameTemplateDialog({
  item,
  onOpenChange,
  onCloseAutoFocus,
}: {
  item: TemplateRenameTarget | null;
  onOpenChange: (open: boolean) => void;
  /** 关上后焦点放哪（默认交给弹窗自己）。 */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  // 关上时留着上一张：收起动画（180ms）里弹窗不变空；内容随弹窗收起卸下，下次打开是全新的一份
  const [shown, setShown] = useState(item);
  if (item !== null && item !== shown) setShown(item);
  return (
    <ForgeDialogRoot open={item !== null} onOpenChange={onOpenChange}>
      <ForgeDialogContent size="sm" onCloseAutoFocus={onCloseAutoFocus}>
        {shown && <RenameForm key={shown.id} item={shown} onDone={() => onOpenChange(false)} />}
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
