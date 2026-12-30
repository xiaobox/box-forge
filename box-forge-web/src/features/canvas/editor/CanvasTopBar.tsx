import * as SelectPrimitive from "@radix-ui/react-select";
import { ArrowLeft, ChevronDown, Redo2, Undo2 } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  IconButton,
  Input,
  ProjectIcon,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "../../../shared/components/forge";
import { userMessage } from "../../../lib/userMessage";
import { useProjectContext } from "../../shared/project-context";
import { Hint } from "../components/Hint";
import { ExpandSidebarButton } from "../home/ExpandSidebarButton";
import { usePatchCanvas } from "../hooks/useCanvasMutations";
import { isCanvasUnavailable } from "../lib/canvasUnavailable";
import { CANVAS_TITLE_MAX, nameProblem } from "../lib/nodeNames";
import { isApplePlatform } from "../lib/shortcuts";
import { useCanvasDocStore, useCanvasDocument } from "../store/useCanvasDocument";
import type { CanvasDoc } from "../types";
import { RunAllControl } from "./RunAllControl";
import { SaveAsTemplateButton } from "./SaveAsTemplateButton";
import { SaveStatus } from "./SaveStatus";

/** 顶栏下方贴着控件的一行说明（名称不合规、没存上的原因）。 */
function InlineAlert({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="absolute left-0 top-full z-30 mt-1 whitespace-nowrap rounded-md border border-border bg-surface px-2 py-1 text-2xs text-error shadow-elev-2"
    >
      {children}
    </p>
  );
}

function TitleEditor({ doc }: { doc: CanvasDoc }) {
  const [draft, setDraft] = useState<string | null>(null);
  // editing 可以提交；saving 请求在路上（回车、失焦都不重复发）；closed 已结束——输入框被摘掉时浏览器可能再补一次失焦
  const phase = useRef<"editing" | "saving" | "closed">("closed");
  const patch = usePatchCanvas();
  const store = useCanvasDocStore();
  if (doc.readonly) return <h1 className="min-w-0 truncate px-2 text-sm font-medium text-fg">{doc.title}</h1>;
  if (draft === null) {
    return (
      <h1 className="min-w-0">
        <button
          type="button"
          aria-label={`画布名称：${doc.title}，点击修改`}
          title={doc.title}
          onClick={() => {
            phase.current = "editing";
            patch.reset();
            setDraft(doc.title);
          }}
          className="block max-w-[min(28rem,40vw)] truncate rounded-md px-2 py-1 text-left text-sm font-medium text-fg transition-colors duration-instant hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40"
        >
          {doc.title}
        </button>
      </h1>
    );
  }
  const problem = nameProblem(draft, CANVAS_TITLE_MAX);
  // 与侧栏改名同一口径：没存上时输入框留着、说出原因，改一下或回车再试，Esc 放弃
  const failure = patch.isError && !isCanvasUnavailable(patch.error) ? userMessage(patch.error, "没有保存成功，请稍后再试") : null;
  const close = () => {
    phase.current = "closed";
    setDraft(null);
  };
  const confirm = () => {
    if (phase.current !== "editing" || problem) return;
    const next = draft.trim();
    if (next === doc.title) return close();
    phase.current = "saving";
    patch.mutate(
      { id: doc.id, body: { title: next } },
      {
        onSuccess: close,
        onError: (error) => {
          if (isCanvasUnavailable(error)) store.getState().notifyGone();
          else phase.current = "editing";
        },
      },
    );
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) confirm();
    if (event.key === "Escape") close();
  };
  return (
    <div className="relative min-w-0">
      <Input
        compact
        autoFocus
        aria-label="画布名称"
        aria-invalid={problem || failure ? true : undefined}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          if (patch.isError) patch.reset();
        }}
        onKeyDown={onKeyDown}
        onBlur={() => (problem ? close() : confirm())}
        className="w-[min(28rem,40vw)]"
      />
      {(problem || failure) && <InlineAlert>{problem ?? failure}</InlineAlert>}
    </div>
  );
}

function ProjectPill({ doc }: { doc: CanvasDoc }) {
  const { projects } = useProjectContext();
  const patch = usePatchCanvas();
  const store = useCanvasDocStore();
  const content = (
    <span className="flex min-w-0 items-center gap-1.5">
      {doc.project_name && (
        <ProjectIcon name={doc.project_name} color={doc.project_color} iconUrl={doc.project_icon_url} decorative />
      )}
      <span className="truncate">{doc.project_name ?? "未选择项目"}</span>
    </span>
  );
  if (doc.readonly) {
    return <span className="inline-flex h-8 max-w-52 items-center px-2 text-xs text-fg-muted">{content}</span>;
  }
  const failure =
    patch.isError && !isCanvasUnavailable(patch.error) ? `业务项目没换成：${userMessage(patch.error, "请检查网络后重试")}` : null;
  return (
    <div className="relative min-w-0">
      <Select
        value={doc.project_id ?? undefined}
        onOpenChange={(open) => {
          if (open && patch.isError) patch.reset();
        }}
        onValueChange={(id) => {
          // Radix 的隐藏原生 select 偶尔会发一个空串（接口约定 WS-C 教训），忽略
          if (!id || id === doc.project_id) return;
          patch.mutate(
            { id: doc.id, body: { project_id: id } },
            {
              onError: (error) => {
                if (isCanvasUnavailable(error)) store.getState().notifyGone();
              },
            },
          );
        }}
      >
        {/* 顶栏里的轻量触发器：共享 SelectTrigger 是表单尺寸（h-10、满宽、带底色），这里要贴着名称、按内容收宽 */}
        <SelectPrimitive.Trigger
          aria-label="业务项目"
          className="inline-flex h-8 min-w-0 max-w-56 items-center gap-1.5 rounded-md px-2 text-xs text-fg-muted outline-none transition-colors duration-instant hover:bg-surface-2 hover:text-fg focus-visible:ring-2 focus-visible:ring-ember-500/40 data-[state=open]:bg-surface-2 data-[state=open]:text-fg"
        >
          {content}
          <SelectPrimitive.Icon asChild>
            <ChevronDown size={14} strokeWidth={1.75} className="shrink-0 text-fg-subtle" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectContent>
          <SelectGroup>
            {/* 一句说明，也是这组选项的名字（读屏在列表里能听到）；不用共享 SelectLabel 的字距拉开小标题样式 */}
            <SelectPrimitive.Label className="px-2.5 pb-1.5 pt-1 text-2xs text-fg-subtle">
              修改只影响之后提交的生成
            </SelectPrimitive.Label>
            {projects.map((project) => (
              <SelectItem key={project.id} value={project.id}>
                <span className="flex min-w-0 items-center gap-2">
                  <ProjectIcon name={project.name} color={project.color} iconUrl={project.icon_url} decorative />
                  <span className="truncate">{project.name}</span>
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {failure && <InlineAlert>{failure}</InlineAlert>}
    </div>
  );
}

function ShortcutHint({ action, keys }: { action: string; keys: string }) {
  return (
    <span className="flex items-center gap-2">
      <span>{action}</span>
      <span className="tabular-nums text-fg-subtle">{keys}</span>
    </span>
  );
}

/** disabled：模版编辑器保存进行中锁住（画布编辑页不给）。 */
export function HistoryButtons({ disabled = false }: { disabled?: boolean }) {
  const store = useCanvasDocStore();
  const undoLabel = useCanvasDocument((s) => s.undoStack.at(-1)?.label ?? null);
  const redoLabel = useCanvasDocument((s) => s.redoStack.at(-1)?.label ?? null);
  const [apple] = useState(isApplePlatform);
  return (
    <>
      <Hint side="bottom" label={<ShortcutHint action={undoLabel ? `撤销：${undoLabel}` : "撤销"} keys={apple ? "⌘Z" : "Ctrl+Z"} />}>
        <IconButton
          size="sm"
          data-canvas-undo
          label={undoLabel ? `撤销：${undoLabel}` : "没有可以撤销的"}
          disabled={disabled || !undoLabel}
          onClick={() => store.getState().undo()}
        >
          <Undo2 size={15} strokeWidth={1.85} />
        </IconButton>
      </Hint>
      <Hint side="bottom" label={<ShortcutHint action={redoLabel ? `重做：${redoLabel}` : "重做"} keys={apple ? "⇧⌘Z" : "Ctrl+Shift+Z"} />}>
        <IconButton
          size="sm"
          label={redoLabel ? `重做：${redoLabel}` : "没有可以重做的"}
          disabled={disabled || !redoLabel}
          onClick={() => store.getState().redo()}
        >
          <Redo2 size={15} strokeWidth={1.85} />
        </IconButton>
      </Hint>
    </>
  );
}

/** 编辑页顶栏（spec §9.3）：返回 · 名称 · 业务项目 · 保存状态 · 撤销重做 · 保存为模版 · 运行全部（运行中换成进度与「停止」）。 */
export function CanvasTopBar({ doc }: { doc: CanvasDoc }) {
  const navigate = useNavigate();
  return (
    <header className="relative z-20 flex min-h-12 shrink-0 flex-wrap items-center gap-x-1 gap-y-2 border-b border-border bg-bg px-4 py-2 md:h-12 md:flex-nowrap md:py-0 lg:px-8">
      {/* 侧栏没有常驻（收起了，或窄屏只能开抽屉）时给展开入口：顶栏第一格，与首页、侧栏里的「收起侧栏」同一位置。
          与「返回」同在一个没有间距的组里：「展开侧栏」那一格自带间距，宽 0 时整格不占位 */}
      <div className="flex shrink-0 items-center">
        <ExpandSidebarButton />
        <IconButton size="sm" label="返回画布首页" onClick={() => navigate("/canvas")}>
          <ArrowLeft size={15} />
        </IconButton>
      </div>
      <span aria-hidden className="mx-1 h-4 w-px bg-border" />
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <TitleEditor doc={doc} />
        <ProjectPill doc={doc} />
      </div>
      {!doc.readonly && (
        <div className="flex w-full shrink-0 items-center justify-end gap-1 md:w-auto md:pl-2">
          <SaveStatus />
          <span aria-hidden className="mx-2 h-4 w-px bg-border" />
          <HistoryButtons />
          <span aria-hidden className="mx-2 h-4 w-px bg-border" />
          <div className="flex items-center gap-2">
            <SaveAsTemplateButton />
            <RunAllControl />
          </div>
        </div>
      )}
    </header>
  );
}
