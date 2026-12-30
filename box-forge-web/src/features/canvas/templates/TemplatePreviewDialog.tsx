import { LayoutTemplate, RotateCcw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import {
  Alert,
  Button,
  EmptyState,
  ForgeDialogClose,
  ForgeDialogContent,
  ForgeDialogDescription,
  ForgeDialogRoot,
  ForgeDialogTitle,
  Skeleton,
} from "../../../shared/components/forge";
import { ApiError } from "../../../lib/api";
import { relativeTime } from "../../../lib/relativeTime";
import { createCanvasUiStore } from "../editor/canvasUiStore";
import type { CanvasTemplateDetail } from "../types";
import { TemplateCanvasView } from "./TemplateCanvasView";
import { templateOwnerText } from "./templateOwner";
import { TEMPLATE_PREVIEW_MODEL_AFTER, templateFlowCounts, templatePreviewSourceNote, type TemplatePreviewMode } from "./templatePreview";
import { TemplateOwnerLabel } from "./TemplateOwnerLabel";
import { useTemplateAssetPreviews, useTemplateDetail } from "./useTemplates";

/** 关上后等收起动画（180ms）播完再卸下内容，同 CanvasAssetPreview。 */
const UNMOUNT_DELAY_MS = 220;

interface Props {
  busy?: boolean;
  /** 要预览的模版；null = 关着（关的过程里保留上一张，收起动画播完再卸）。 */
  templateId: string | null;
  /** 打开时卡片 / 表格行已知是不是示例：详情没到时说明就用它，不先显示普通说明再跳。 */
  isExample?: boolean;
  onOpenChange: (open: boolean) => void;
  /** 首页新建（new）、空白画布应用（apply）、管理中心只看（view）：说明文字跟着变。 */
  mode: TemplatePreviewMode;
  /** 底部主操作（任务 25）：拿到详情后渲染。 */
  action?: (detail: CanvasTemplateDetail) => ReactNode;
  /** 主操作没做成时的一句说明（如「模版刚更新过，请再看一眼」）。 */
  notice?: string | null;
  /** 说明的语气：提醒（模版刚更新过，琥珀）或这次没成（红色）。默认提醒。 */
  noticeTone?: "warning" | "error";
}

function PreviewContent({ templateId, isExample, mode, action, notice, noticeTone, busy }: Omit<Props, "onOpenChange" | "templateId"> & { templateId: string }) {
  const detail = useTemplateDetail(templateId);
  const data = detail.data;
  const assets = useTemplateAssetPreviews(data);
  const [ui] = useState(createCanvasUiStore);
  const gone = detail.error instanceof ApiError && detail.error.status === 404;
  const shown = gone ? undefined : data;
  const hasOwner = shown ? templateOwnerText(shown) !== null : false;
  const issueCount = shown ? Object.keys(shown.model_issues).length : 0;
  const counts = shown ? templateFlowCounts(shown.snapshot) : null;
  // 详情到了以详情为准；没到时用调用方已知的，都不知道按普通模版
  const isExampleNote = shown?.is_example ?? isExample ?? false;
  // Esc 逐层关（spec §6.3）：完整预览是更上层的弹层，Radix 只把 Esc 交给最上层；这里是第二层——浮层开着先关浮层
  const onEscapeKeyDown = (event: KeyboardEvent | ReactKeyboardEvent) => {
    if (ui.getState().inspectorFor === null) return;
    event.preventDefault();
    ui.getState().clearSelection();
  };

  let body: ReactNode;
  // 已删除优先：打开后被删，详情重取回 404 时 TanStack 仍保留上一份 data，画布与主操作要一起收起
  if (gone) {
    body = (
      <div className="flex h-full items-center justify-center px-4">
        {/* 管理中心打开的（view）没有「模版库」可回：只说删了，给个「关闭」 */}
        {mode === "view" ? (
          <EmptyState
            icon={<LayoutTemplate size={24} strokeWidth={1.75} />}
            title="这个模版已经删除了"
            action={
              <ForgeDialogClose asChild>
                <Button variant="anvil">关闭</Button>
              </ForgeDialogClose>
            }
          />
        ) : (
          <EmptyState icon={<LayoutTemplate size={24} strokeWidth={1.75} />} title="这个模版已经删除了" description="回到模版库换一个看看。" />
        )}
      </div>
    );
  } else if (shown && assets.settled) {
    // 示例预览这一批到了（或确定没取到）再挂画布：卡片按示例的已知尺寸定高，首屏视角量到的就是最终高度，示例图到了卡片不再变高
    body = <TemplateCanvasView key={`${shown.id}:${shown.version}`} detail={shown} assets={assets} ui={ui} />;
  } else if (!shown && detail.isError) {
    body = (
      <div className="flex h-full items-center justify-center px-4">
        <EmptyState
          icon={<LayoutTemplate size={24} strokeWidth={1.75} />}
          title="模版没加载出来"
          description="检查网络后重试。"
          action={
            <Button variant="anvil" iconLeft={<RotateCcw size={14} />} onClick={() => void detail.refetch()}>
              重试
            </Button>
          }
        />
      </div>
    );
  } else {
    body = (
      <div className="flex h-full items-center justify-center" aria-busy="true">
        <Skeleton className="h-2/3 w-2/3 rounded-xl" />
      </div>
    );
  }

  return (
    <ForgeDialogContent
      hideClose={busy}
      className="flex h-[90vh] flex-col !max-w-7xl"
      onEscapeKeyDown={onEscapeKeyDown}
      // 没有说明时不指向说明（读屏不读一个不存在的元素）
      {...(gone ? { "aria-describedby": undefined } : {})}
    >
      <header className="shrink-0 px-6 pb-4 pr-16 pt-5">
        <ForgeDialogTitle className="truncate font-display text-lg font-bold tracking-tight text-fg">
          {data?.title ?? "模版预览"}
        </ForgeDialogTitle>
        {shown && (
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
            {hasOwner && (
              <>
                <TemplateOwnerLabel template={shown} />
                <span aria-hidden>·</span>
              </>
            )}
            <span className="tabular">更新于 {relativeTime(shown.updated_at)}</span>
            {counts && (
              <>
                <span aria-hidden>·</span>
                <span className="tabular">{counts.nodes} 个节点</span>
                <span aria-hidden>·</span>
                <span className="tabular">{counts.edges} 条连线</span>
                {counts.notes > 0 && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="tabular">{counts.notes} 个便签</span>
                  </>
                )}
              </>
            )}
          </p>
        )}
        {/* 模版已删除：没有示例可说，不显示 */}
        {!gone && (
          <ForgeDialogDescription className="mt-2 text-xs leading-relaxed text-fg-subtle">{templatePreviewSourceNote({ is_example: isExampleNote }, mode)}</ForgeDialogDescription>
        )}
        {issueCount > 0 && (
          <p className="mt-1 text-xs leading-relaxed text-warning">{`有 ${issueCount} 个节点的模型你现在用不了，${TEMPLATE_PREVIEW_MODEL_AFTER[mode]}`}</p>
        )}
        {notice && (
          <Alert role="alert" variant={noticeTone ?? "warning"} className="mt-3">
            {notice}
          </Alert>
        )}
      </header>
      <div className="relative min-h-0 flex-1 border-y border-border bg-bg">{body}</div>
      {/* 关闭在右上角（ForgeDialogContent 自带）；底部只放调用方给的主操作 */}
      {shown && action && <footer className="flex shrink-0 items-center justify-end gap-3 px-6 py-3">{action(shown)}</footer>}
    </ForgeDialogContent>
  );
}

/**
 * 模版只读预览大弹窗（spec §6，接口约定「画布 · 模版预览」）：约 90% 视口高、最宽 7xl，开合 180ms；
 * 头部 模版名 · 归属人（或「系统模版」）· 更新于 · N 个节点 · N 条连线（· N 个便签），两行说明；主体是只读画布；右上角关闭，底部只有调用方给的主操作。
 *
 * 读详情、建界面仓库的 PreviewContent 挂在 Root 下（它自己渲染 Content），Root 关上并不卸下它：所以每次打开算一轮，
 * 内容按「模版 id + 第几轮」挂载——关上再开同一张（哪怕收起动画还没播完）也是全新的一份：重取详情（模型问题按此刻的
 * 权限算，spec §6.2）、选中与浮层清空；关上后等收起动画播完把内容卸下，示例地址不再在后台按时重取。
 */
export function TemplatePreviewDialog({ templateId, isExample, onOpenChange, mode, action, notice = null, noticeTone = "warning", busy = false }: Props) {
  // 是不是示例随这一轮记下：收起动画期间调用方已清掉状态，说明不跟着变
  const [shown, setShown] = useState<{ id: string; round: number; isExample?: boolean } | null>(
    templateId === null ? null : { id: templateId, round: 0, isExample },
  );
  const [lastId, setLastId] = useState<string | null>(templateId);
  // 开着却没挂上这一张（渲染中记下的「这一轮」被冲掉，见下）时就地补回：只会在开着时补，补上后条件不再成立
  if (templateId !== lastId || (templateId !== null && shown?.id !== templateId)) {
    setLastId(templateId);
    if (templateId !== null) setShown({ id: templateId, round: (shown?.round ?? 0) + 1, isExample });
  }
  // 只在确有内容要卸下时排定时器。本来就没内容时也 setShown(null)：值没变，React 跳过渲染但仍把这次更新按普通
  // 优先级留在队列里（不标到根上）；下一次点开的渲染跳过它，渲染中记下的「这一轮」因此不进基础状态，随后补跑
  // 那次普通优先级的更新时从旧的 null 重放，「这一轮」被冲掉、弹窗打不开。与 StrictMode 无关，生产同样会发生
  const hasContent = shown !== null;
  useEffect(() => {
    if (templateId !== null || !hasContent) return;
    const timer = window.setTimeout(() => setShown(null), UNMOUNT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [templateId, hasContent]);
  // 关掉后焦点回到打开它的卡片（同 CanvasAssetPreview）：弹窗没有 Radix 的触发按钮，不还的话焦点掉到页面上。
  // 打开时在布局阶段记下（弹窗在之后的副作用里才把焦点移进去）；关上时在副作用里还（弹窗此时已解除焦点圈定），卡片已不在页面上就不还
  const open = templateId !== null;
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }, [open]);
  useEffect(() => {
    if (open) return;
    const target = opener.current;
    opener.current = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }, [open]);
  return (
    <ForgeDialogRoot open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      {shown && (
        <PreviewContent
          key={`${shown.id}:${shown.round}`}
          templateId={shown.id}
          isExample={shown.isExample}
          mode={mode}
          action={action}
          notice={notice}
          noticeTone={noticeTone}
          busy={busy}
        />
      )}
    </ForgeDialogRoot>
  );
}
