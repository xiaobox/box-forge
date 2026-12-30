import { LayoutTemplate, RotateCcw } from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Alert,
  Button,
  ForgeDialogClose,
  ForgeDialogCloseButton,
  ForgeDialogContent,
  ForgeDialogFooter,
  ForgeDialogHeader,
  ForgeDialogRoot,
  Input,
  Skeleton,
  ToggleGroup,
  type ToggleOption,
} from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { userMessage } from "../../../lib/userMessage";
import { CANVAS_TITLE_MAX, codePointLength, nameProblem } from "../lib/nodeNames";
import type { CanvasAssetPreview, TemplatePublishBody, TemplatePublishPreview, TemplatePublishResult, TemplateSkippedResult } from "../types";
import { TemplatePublishStale, TemplateUnavailable, TemplateVersionConflict } from "./api";
import { PublishAssetTile } from "./PublishAssetTile";
import { usePublishPreview, usePublishTemplate } from "./useTemplates";

/** PRD §8.1 原文。 */
const FIXED_NOTE =
  "发布后，所有用户都可以查看此模版的流程、提示词、便签及示例素材和产出，并通过模版创建自己的画布。输入素材和附件会随模版带入新画布，生成结果需重新运行。后续修改当前画布不会自动更新模版。";
const SKIP_TEXT: Readonly<Record<TemplateSkippedResult["reason"], string>> = {
  changed: "设置改过，重新生成后再发布即可带上",
  cannot_generate: "这个节点现在不能生成（模型已下线 / 没有权限 / 缺输入），不会带上结果",
};
/** 原模版刚被改过（409 template_version_conflict）：弹窗已就地重取清单、换上最新版本，作者再点一次即可——不用照服务端那句「请重新打开发布窗口」。 */
const VERSION_CONFLICT_NOTE = "这个模版刚被修改过，已换成最新的，请再确认一次";
type Mode = "new" | "update";
type Owner = "me" | "system";
const OWNER_OPTIONS: Array<ToggleOption<Owner>> = [
  { value: "me", label: "我" },
  { value: "system", label: "系统模版" },
];
type PublishMutation = ReturnType<typeof usePublishTemplate>;
/** 中间内容区：标题与底栏按钮都在它外面常驻，只有这里滚动。 */
const SCROLL_AREA = "forge-scroll-thin min-h-0 flex-1 overflow-y-auto px-6 pb-5 pt-1 sm:px-8";
const RADIO_ROW =
  "flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm text-fg transition-colors duration-instant hover:bg-surface-2 has-[:checked]:border-ember-500/60 has-[:checked]:bg-ember-500/[0.06] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60";

function targetNote(preview: TemplatePublishPreview): string | null {
  if (preview.target?.status === "deleted") return "原模版已删除，可以另存为新模版";
  if (preview.target?.status === "not_maintainable") return "你已不能维护原模版，可以另存为新模版";
  return null;
}

function AssetGroup({ label, items }: { label: string; items: CanvasAssetPreview[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="text-2xs text-fg-subtle">{`${label} · ${items.length}`}</p>
      <ul aria-label={label} className="mt-1.5 grid grid-cols-[repeat(auto-fill,theme(spacing.16))] gap-2">
        {items.map((item) => (
          <PublishAssetTile key={item.asset_id} preview={item} />
        ))}
      </ul>
    </div>
  );
}

interface FormProps {
  canvasId: string;
  publish: PublishMutation;
  onDone: () => void;
  onPublished: (result: TemplatePublishResult) => void;
}

/** 挂在弹窗内容里：关上即卸载，下次打开是新的表单，清单重取（不沿用旧清单）。发布请求由弹窗持有（复制进行中弹窗关不掉）。 */
function PublishForm({ canvasId, publish, onDone, onPublished }: FormProps) {
  const preview = usePublishPreview(canvasId, true);
  const nameRef = useRef<HTMLInputElement>(null);
  const [preferred, setPreferred] = useState<Mode>("update");
  const [titles, setTitles] = useState<Partial<Record<Mode, string>>>({});
  const [owner, setOwner] = useState<Owner>("me");
  const [submitted, setSubmitted] = useState(false);
  const data = preview.data;

  if (!data) {
    return (
      <div className="px-6 pb-6 pt-1 sm:px-8 sm:pb-7">
        {preview.isError ? (
          <div className="flex items-center gap-3 text-sm text-fg-muted">
            没能读出要公开的内容
            <Button size="sm" variant="ghost" iconLeft={<RotateCcw size={13} />} onClick={() => void preview.refetch()}>
              重试
            </Button>
          </div>
        ) : (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-10 rounded-md" />
            <Skeleton className="h-24 rounded-md" />
          </div>
        )}
      </div>
    );
  }

  // 有可更新的原模版时默认更新；原模版不可更新（含发布时刚变得不可用、重取后）只能另存
  const updatable = data.target?.status === "updatable";
  const mode: Mode = updatable && preferred === "update" ? "update" : "new";
  const title = titles[mode] ?? (mode === "update" ? (data.target?.title ?? "") : data.canvas_title);
  const problem = nameProblem(title, CANVAS_TITLE_MAX);
  const showProblem = problem !== null && (submitted || titles[mode] !== undefined);
  // 没有公开素材、也没有示例结果时发布不复制任何文件：进行中只说「正在发布」
  const copiesAssets = data.uploads.length + data.works.length + data.result_count > 0;
  const error = publish.error;
  const note = targetNote(data);
  // 「请再确认」（琥珀）：素材有变化 / 原模版刚被改过，弹窗都已就地换成最新的，再点一次即可
  let reconfirm: string | null = null;
  if (error instanceof TemplatePublishStale) reconfirm = error.message;
  else if (error instanceof TemplateVersionConflict) reconfirm = VERSION_CONFLICT_NOTE;
  // 原模版刚变得不可用：原因只说一处，贴在按钮上方；清单重取回来后按原模版此刻的状态说
  const unavailable = error instanceof TemplateUnavailable;
  let failure: string | null = null;
  if (unavailable) failure = note ?? error.message;
  else if (error && !reconfirm) failure = userMessage(error, "没有发布成功，请稍后再试");
  // 409 之后清单正在重取：等最新的到了再发，免得带着旧依据再撞一次
  const refreshing = preview.isFetching;
  // 复制示例素材进行中：发布方式、名称、归属一并锁住，界面与正在发布的内容对得上
  const locked = publish.isPending;
  const ownerOptions = locked ? OWNER_OPTIONS.map((option) => ({ ...option, disabled: true })) : OWNER_OPTIONS;

  function choose(next: Mode) {
    setPreferred(next);
    // 换了发布方式，上一次的提示不再挂着
    if (!publish.isPending) publish.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!data || publish.isPending || refreshing) return;
    setSubmitted(true);
    if (problem) {
      nameRef.current?.focus();
      return;
    }
    const body: TemplatePublishBody =
      mode === "update" && data.target
        ? {
            mode: "update",
            title: title.trim(),
            template_id: data.target.template_id,
            template_version: data.target.version,
            assets_digest: data.assets_digest,
          }
        : { mode: "new", title: title.trim(), assets_digest: data.assets_digest, as_system: data.can_publish_system && owner === "system" };
    // 原模版刚变得不可用 / 刚被改过：钩子重取清单，原模版状态与版本就地换成最新的；素材有变化：钩子换上服务端带回的清单
    publish.mutate(body, {
      onSuccess: (result) => {
        onPublished(result);
        onDone();
      },
    });
  }

  let assets: ReactNode = <p className="text-xs text-fg-muted">这张画布没有要公开的素材。</p>;
  if (data.uploads.length > 0 || data.works.length > 0) {
    assets = (
      <div className="space-y-3">
        <AssetGroup label="本机上传" items={data.uploads} />
        <AssetGroup label="来自我的作品" items={data.works} />
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className={cx(SCROLL_AREA, "space-y-5")} data-publish-scroll>
        {updatable && data.target ? (
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-fg-subtle">发布方式</legend>
            <label className={RADIO_ROW}>
              <input
                type="radio"
                name="publish-mode"
                checked={mode === "update"}
                disabled={locked}
                onChange={() => choose("update")}
                className="accent-ember-500"
              />
              {`更新原模版「${data.target.title}」`}
            </label>
            <label className={RADIO_ROW}>
              <input
                type="radio"
                name="publish-mode"
                checked={mode === "new"}
                disabled={locked}
                onChange={() => choose("new")}
                className="accent-ember-500"
              />
              另存为新模版
            </label>
          </fieldset>
        ) : (
          note && !unavailable && <p className="text-xs leading-relaxed text-fg-muted">{note}</p>
        )}
        <label className="block">
          <span className="flex items-center justify-between text-xs font-medium text-fg-subtle">
            名称
            <span className={cx("tabular text-2xs", showProblem && "text-error")}>
              {codePointLength(title.trim())}/{CANVAS_TITLE_MAX}
            </span>
          </span>
          <Input
            ref={nameRef}
            compact
            aria-label="模版名称"
            aria-invalid={showProblem || undefined}
            disabled={locked}
            value={title}
            onChange={(event) => setTitles((current) => ({ ...current, [mode]: event.target.value }))}
            className="mt-2"
          />
          {showProblem && <span className="mt-1 block text-2xs text-error">{problem}</span>}
        </label>
        {mode === "new" && data.can_publish_system && (
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-fg-subtle">归属</span>
            <ToggleGroup ariaLabel="归属" value={owner} onValueChange={setOwner} options={ownerOptions} />
          </div>
        )}
        <section aria-labelledby="publish-assets-heading" className="space-y-3">
          <h3 id="publish-assets-heading" className="text-xs font-medium text-fg-subtle">
            会公开的素材
          </h3>
          {assets}
          <p className="text-xs text-fg-muted">
            {data.result_count > 0 ? `另有 ${data.result_count} 个节点的生成结果会作为示例公开` : "没有可以作为示例公开的生成结果"}
          </p>
          {data.skipped_results.length > 0 && (
            <ul className="space-y-1 text-xs leading-relaxed text-fg-subtle">
              {data.skipped_results.map((item) => (
                <li key={item.node_id}>{`「${item.name}」${SKIP_TEXT[item.reason]}`}</li>
              ))}
            </ul>
          )}
        </section>
        <p className="text-sm leading-relaxed text-fg-muted">{FIXED_NOTE}</p>
      </div>
      {/* 再确认 / 失败的说明贴在按钮上方、不进滚动区：清单一长，放在内容末尾会落在可视区外，作者点完发布看不到为什么没发出去 */}
      <div className="shrink-0 space-y-3 border-t border-border px-6 py-4 sm:px-8">
        {reconfirm && <Alert variant="warning">{reconfirm}</Alert>}
        {failure && <Alert variant="error">{failure}</Alert>}
        <ForgeDialogFooter className="pt-0">
          <Button type="button" variant="ghost" disabled={publish.isPending} onClick={onDone}>
            取消
          </Button>
          <Button type="submit" variant="anvil" loading={publish.isPending} disabled={refreshing}>
            {publish.isPending ? (copiesAssets ? "正在复制示例素材" : "正在发布") : "发布到模版库"}
          </Button>
        </ForgeDialogFooter>
      </div>
    </form>
  );
}

interface Props {
  canvasId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPublished: (result: TemplatePublishResult) => void;
}

/**
 * 发布弹窗（spec §5.2，PRD §8.1）：原模版可更新时先选「更新原模版「X」/ 另存为新模版」（默认更新）；名称；系统管理员另存时可选
 * 归属；公开素材两组（本机上传 / 来自我的作品）、示例结果说明与不带的原因；固定说明；「取消」不发布、不留记录。
 * 素材在预览之后有变化时服务端拒收、带回新清单，这里就地换上请作者再确认（作者确认的就是最终公开的）。
 * 标题与底栏按钮常驻，只滚中间内容。复制示例素材进行中（最长约两分钟）弹窗关不掉：「取消」与关闭置灰、Esc 与点遮罩不关，
 * 结束后照常回报成功或说明失败（spec §5.2 第 6 条「取消不发布」——请求已发出就不能让作者以为取消了）。
 */
export function PublishTemplateDialog({ canvasId, open, onOpenChange, onPublished }: Props) {
  const publish = usePublishTemplate(canvasId);
  const busy = publish.isPending;
  const close = () => {
    publish.reset();
    onOpenChange(false);
  };
  const handleOpenChange = (next: boolean) => {
    if (next) onOpenChange(true);
    else if (!busy) close();
  };
  return (
    <ForgeDialogRoot open={open} onOpenChange={handleOpenChange}>
      <ForgeDialogContent size="xl" hideClose className="flex max-h-[85vh] flex-col">
        <ForgeDialogClose asChild>
          <ForgeDialogCloseButton disabled={busy} className="absolute right-4 top-4 z-10 disabled:pointer-events-none disabled:opacity-50" />
        </ForgeDialogClose>
        <div className="shrink-0 pb-4 pl-6 pr-16 pt-6 sm:pl-8 sm:pt-7">
          <ForgeDialogHeader
            icon={<LayoutTemplate size={18} strokeWidth={1.75} />}
            title="保存为模版"
            description="把这张画布的流程发布到模版库，大家都能预览并用它新建画布。"
          />
        </div>
        <PublishForm canvasId={canvasId} publish={publish} onDone={close} onPublished={onPublished} />
      </ForgeDialogContent>
    </ForgeDialogRoot>
  );
}
