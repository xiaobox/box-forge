import { useQueryClient } from "@tanstack/react-query";
import { ReactFlowProvider } from "@xyflow/react";
import { LayoutTemplate } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useStore } from "zustand";
import { Alert, Button, ConfirmDialog, EmptyState, Skeleton } from "../../../../shared/components/forge";
import { ApiError } from "../../../../lib/api";
import { ADMIN_CANVAS_TEMPLATES_PATH } from "../../../../shared/generations/routes";
import { userMessage } from "../../../../lib/userMessage";
import type { CanvasEditorValue } from "../../editor/CanvasEditorContext";
import { EditorLoading } from "../../editor/CanvasEditorPage";
import { createCanvasUiStore } from "../../editor/canvasUiStore";
import { EditorSurface } from "../../editor/EditorSurface";
import { onFilesDrop, onFilesOver } from "../../editor/fileDragGuard";
import { PreviewNotice } from "../../editor/PreviewNotice";
import { isCanvasUnavailable } from "../../lib/canvasUnavailable";
import { CANVAS_TITLE_MAX, nameProblem } from "../../lib/nodeNames";
import { createCanvasDocStore } from "../../store/canvasDocStore";
import type { CanvasTemplateDetail } from "../../types";
import { TemplateInvalid, TemplateVersionConflict } from "../api";
import { TemplateCanvasProviders } from "../TemplateCanvasProviders";
import { isNotFound, templateEditKey, useSaveTemplate, useTemplateAssetPreviews, useTemplateEditDetail } from "../useTemplates";
import { localPostOps, templateDirty, templateEditDoc, templateEditState } from "./templateEditDoc";
import { TemplateEditContext, type TemplateEditValue } from "./templateEditContext";
import { TemplateEditorTopBar } from "./TemplateEditorTopBar";
import { TemplateLeaveGuard } from "./TemplateLeaveGuard";

/** 「已保存」提示停留多久。 */
const SAVED_NOTE_MS = 3000;

/**
 * 离开编辑器：站内点进来的（模版库、管理中心）后退，回到进入前的档位、搜索词与滚动位置，历史也不多一层；
 * 直接打开的深链（首条历史）没有可退的地方，去 backTo。
 */
function useLeaveEditor(backTo: string): () => void {
  const navigate = useNavigate();
  const { key } = useLocation();
  return useCallback(() => {
    if (key !== "default") void navigate(-1);
    else void navigate(backTo);
  }, [key, navigate, backTo]);
}

type TemplateEditGoneReason = "gone" | "not_enabled" | "example";

const GONE_TEXT: Readonly<Record<TemplateEditGoneReason, { title: string; description: string }>> = {
  not_enabled: { title: "你的团队还没有开通画布", description: "开通后才能编辑模版，请联系管理员开通。" },
  example: { title: "示例模版不能编辑", description: "可以通过它新建画布，在自己的画布里改。" },
  gone: { title: "这个模版打不开了", description: "可能已经删除，或已不在你的管理范围内。" },
};

/**
 * 打不开：不存在 / 已删 / 不在管理范围内（404、can_maintain 为假），没开通画布（403，D44），
 * 或是内置示例（只读，spec 2026-10-07 §9）。
 */
function TemplateEditGone({ onLeave, reason }: { onLeave: () => void; reason: TemplateEditGoneReason }) {
  const text = GONE_TEXT[reason];
  return (
    <div className="flex h-full flex-1 items-center justify-center px-4">
      <EmptyState
        icon={<LayoutTemplate size={24} strokeWidth={1.75} />}
        title={text.title}
        description={text.description}
        action={
          <Button variant="anvil" onClick={onLeave}>
            返回
          </Button>
        }
      />
    </div>
  );
}

interface EditorProps {
  detail: CanvasTemplateDetail;
  onLeave: () => void;
  justSaved: boolean;
  /** 保存成功：父层换上保存接口返回的详情（版本变了，编辑器按新版本重挂，D45）。 */
  onSaved: (saved: CanvasTemplateDetail) => void;
  /** 冲突对话框里点「重新载入」：父层重取详情；没取到（网络）时抛出，编辑器留着修改并说明。 */
  onReload: () => Promise<void>;
}

/** 一次编辑：本地文档仓库（不提交、不订阅推送）+ 编辑页画布层（templateEdit）+ 顶栏 + 离开提示 + 冲突对话框。 */
function TemplateEditor({ detail, onLeave, justSaved, onSaved, onReload }: EditorProps) {
  const doc = useMemo(() => templateEditDoc(detail), [detail]);
  const [store] = useState(() => createCanvasDocStore(doc, { postOps: localPostOps, fetchDoc: async () => doc }));
  const [ui] = useState(createCanvasUiStore);
  const [title, setTitle] = useState(detail.title);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(() => new Set());
  const [conflictOpen, setConflictOpen] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const snapshot = useStore(store, (s) => s.snapshot);
  const hasNodes = Object.keys(snapshot.nodes).length > 0;
  const assets = useTemplateAssetPreviews(detail);
  const state = useMemo(() => templateEditState(detail, snapshot, removed), [detail, snapshot, removed]);
  const save = useSaveTemplate();
  // 保存进行中锁住编辑：成功后按返回的详情整块重挂（D45），在途期间的修改会丢，所以画布只读、快捷键停用
  const locked = save.isPending;
  const editor = useMemo<CanvasEditorValue>(
    () => ({ canvasId: doc.id, readonly: locked, maxNodes: doc.max_nodes, templateEdit: true }),
    [doc, locked],
  );
  const edit = useMemo<TemplateEditValue>(
    () => ({
      examples: detail.examples,
      removed,
      toggleExample: (nodeId) => {
        setFailure(null);
        setRemoved((prev) => {
          const next = new Set(prev);
          if (next.has(nodeId)) next.delete(nodeId);
          else next.add(nodeId);
          return next;
        });
      },
    }),
    [detail.examples, removed],
  );
  const dirty = templateDirty(detail, snapshot, title, removed);
  const nameError = nameProblem(title, CANVAS_TITLE_MAX);
  // 选中只认文档里还在的节点 / 连线（同编辑页）；内容一变，上一次保存失败的说明就不再成立，清掉
  useEffect(
    () =>
      store.subscribe((next, prev) => {
        if (next.snapshot === prev.snapshot) return;
        ui.getState().pruneSelection(next.snapshot);
        setFailure(null);
      }),
    [store, ui],
  );
  const changeTitle = (next: string) => {
    setTitle(next);
    setFailure(null);
  };

  const onSave = () => {
    if (nameError !== null || !hasNodes || locked) return;
    setFailure(null);
    save.mutate(
      {
        id: detail.id,
        body: { version: detail.version, title: title.trim(), snapshot: store.getState().snapshot, removed_examples: [...removed] },
      },
      {
        onSuccess: (saved) => onSaved(saved),
        onError: (error) => {
          if (error instanceof TemplateVersionConflict) setConflictOpen(true);
          else if (isNotFound(error)) setFailure("这个模版已经删除了，或已不在你的管理范围内");
          else if (error instanceof TemplateInvalid) setFailure(error.message);
          else setFailure(userMessage(error, "没有保存成功，请稍后再试"));
        },
      },
    );
  };

  return (
    <TemplateCanvasProviders templateId={detail.id} store={store} state={state} editor={editor} ui={ui} assets={assets}>
      <TemplateEditContext.Provider value={edit}>
        <ReactFlowProvider>
          {/* 拖进来的文件：画布不接（不能上传，E7），这里拦住浏览器「打开这个文件」离开编辑器，显示不能放 */}
          <div className="flex h-full min-h-0 flex-1 flex-col" onDragOver={onFilesOver} onDrop={onFilesDrop}>
            <TemplateEditorTopBar
              title={title}
              onTitleChange={changeTitle}
              nameError={nameError}
              hasNodes={hasNodes}
              dirty={dirty}
              saving={locked}
              justSaved={justSaved && !dirty}
              onCancel={onLeave}
              onSave={onSave}
            />
            {failure && (
              <div className="shrink-0 border-b border-border px-3 py-2">
                <Alert role="alert" variant="error">
                  {failure}
                </Alert>
              </div>
            )}
            <div className="relative min-h-0 flex-1 overflow-hidden">
              {assets.settled ? <EditorSurface /> : <Skeleton className="absolute inset-0 rounded-none" />}
              <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex flex-col items-center gap-2 px-4">
                <PreviewNotice />
              </div>
            </div>
          </div>
        </ReactFlowProvider>
        <TemplateLeaveGuard dirty={dirty} shortcuts={!locked} saving={locked} />
        <ConfirmDialog
          open={conflictOpen}
          onOpenChange={setConflictOpen}
          tone="warning"
          title="这个模版已被其他人修改"
          description="重新载入后再改。重新载入会丢掉这里还没保存的修改，可以先把要改的内容抄下来。"
          confirmLabel="重新载入"
          confirmVariant="anvil"
          cancelLabel="留在这里"
          onConfirm={() => {
            setConflictOpen(false);
            onReload().catch((error: unknown) => setFailure(userMessage(error, "没能重新载入，请检查网络后再试")));
          }}
        />
      </TemplateEditContext.Provider>
    </TemplateCanvasProviders>
  );
}

/**
 * /canvas-templates/:templateId/edit（spec §9，C53 / C54）：登录后即可进入（不在画布试点闸门下，管理员不过试点准入，E1）；
 * 能不能维护以详情的 can_maintain 为准（服务端算，D44），保存时服务端每次再判断；内置示例只读，只给说明（spec 2026-10-07）。站内点进来时「取消」后退；
 * 直接打开时回模版库，?from=admin 时回管理中心。
 * 正在编辑的那一份只在打开、保存成功、点「重新载入」时换（useTemplateEditDetail），别处的失效与重连不会覆盖未保存的修改。
 */
export function TemplateEditorPage() {
  const { templateId = "" } = useParams();
  const [params] = useSearchParams();
  const leave = useLeaveEditor(params.get("from") === "admin" ? ADMIN_CANVAS_TEMPLATES_PATH : "/canvas#templates");
  const queryClient = useQueryClient();
  const detail = useTemplateEditDetail(templateId);
  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => {
    if (!justSaved) return;
    const timer = window.setTimeout(() => setJustSaved(false), SAVED_NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [justSaved]);

  const data = detail.data;
  let body: ReactNode;
  if (detail.isError && isCanvasUnavailable(detail.error)) {
    // 首次打开或点「重新载入」时：已删 / 不在范围内（404），或没开通画布（403）
    const notEnabled = detail.error instanceof ApiError && detail.error.status === 403;
    body = <TemplateEditGone onLeave={leave} reason={notEnabled ? "not_enabled" : "gone"} />;
  } else if (data?.is_example) {
    // 示例只读：说明不能编辑，指向「通过它新建画布」（不出编辑器，也就不会发保存）
    body = <TemplateEditGone onLeave={leave} reason="example" />;
  } else if (data && !data.can_maintain) {
    body = <TemplateEditGone onLeave={leave} reason="gone" />;
  } else if (data) {
    body = (
      <TemplateEditor
        // 版本或这份数据换了（保存成功、重新载入）就整块重挂：本地修改与撤销栈一起清掉
        key={`${data.id}:${data.version}:${detail.dataUpdatedAt}`}
        detail={data}
        onLeave={leave}
        justSaved={justSaved}
        onSaved={(saved) => {
          queryClient.setQueryData(templateEditKey(templateId), saved);
          setJustSaved(true);
        }}
        onReload={async () => {
          setJustSaved(false);
          const result = await detail.refetch();
          // 打不开了（404 / 403）由上面的分支换成说明页；别的失败（网络）交给编辑器说明，修改还在
          if (result.status === "error" && !isCanvasUnavailable(result.error)) throw result.error;
        }}
      />
    );
  } else if (detail.isError) {
    body = (
      <div className="flex h-full flex-1 items-center justify-center px-4">
        <EmptyState
          icon={<LayoutTemplate size={24} strokeWidth={1.75} />}
          title="模版没加载出来"
          description={userMessage(detail.error, "请检查网络后重试。")}
          action={
            <Button variant="anvil" onClick={() => void detail.refetch()}>
              重试
            </Button>
          }
        />
      </div>
    );
  } else {
    body = <EditorLoading />;
  }
  return <div className="flex h-[calc(100vh-4rem)] min-h-0 flex-col bg-bg">{body}</div>;
}
