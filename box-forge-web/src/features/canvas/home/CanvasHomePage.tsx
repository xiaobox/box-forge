import { Plus, RotateCcw, Workflow } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useOutletContext } from "react-router-dom";
import { Button, EmptyState, Skeleton } from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { useRecentCanvases } from "../hooks/useCanvasList";
import { InstantiateDialog } from "../templates/InstantiateDialog";
import { TemplateLibrarySection } from "../templates/TemplateLibrarySection";
import { TemplatePreviewDialog } from "../templates/TemplatePreviewDialog";
import type { CanvasTemplateDetail } from "../types";
import { CanvasCard } from "./CanvasCard";
import type { CanvasShellContext } from "./CanvasShell";
import { CreateCanvasDialog } from "./CreateCanvasDialog";
import { ExpandSidebarButton } from "./ExpandSidebarButton";

const WORKSPACE_NOTE = "你的画布仅在个人工作区展示；系统管理员及所在团队管理员可在管理中心只读查看。";

export function CanvasHomePage() {
  const recent = useRecentCanvases();
  const [creating, setCreating] = useState(false);
  const { sidebarCollapsed } = useOutletContext<CanvasShellContext>();
  const items = recent.data?.items ?? [];
  const location = useLocation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const templatesRef = useRef<HTMLElement>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewExample, setPreviewExample] = useState(false);
  const [instantiating, setInstantiating] = useState<CanvasTemplateDetail | null>(null);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  // 「最近画布」还是骨架时不定位：网格加载出来会把模版库区往下推，停的位置就不对了
  const recentSettled = !recent.isPending;
  // 侧栏「模版库」= 回首页并定位到模版库区；同一个地址再点一次（location.key 变了）也再定位
  useEffect(() => {
    if (location.hash !== "#templates" || !recentSettled) return;
    const section = templatesRef.current;
    section?.scrollIntoView({ block: "start", behavior: "smooth" });
    section?.querySelector<HTMLElement>("#canvas-templates-heading")?.focus({ preventScroll: true });
  }, [location.hash, location.key, recentSettled]);

  return (
    <div className="relative h-full">
      {/* 侧栏没有常驻（收起了，或窗口窄于 lg 只能开抽屉）时「展开侧栏」在内容区左上角那一格（与侧栏里的「收起侧栏」、编辑页顶栏的「展开侧栏」同一位置），不随页面滚走；
          左边距加宽让出这一列：不推开标题，标题、「最近画布」、网格仍同一左缘 */}
      <ExpandSidebarButton className="absolute left-4 top-2.5 z-10 lg:left-8" />
      {/* 滚动区自己做定位容器：里面绝对定位的东西（含 Radix 隐藏的原生 select 等）跟着内容滚、被滚动区裁切，不认到外层去 */}
      <div ref={scrollRef} className="forge-scroll-thin relative h-full overflow-y-auto">
        <div
          data-canvas-home-rail
          className={cx(
            "mx-auto w-full max-w-[2160px] py-8 transition-[padding] duration-short ease-move motion-reduce:transition-none",
            sidebarCollapsed ? "pl-16 pr-4 sm:pr-8 xl:pr-12" : "px-4 sm:px-8 xl:px-12",
          )}
        >
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-3xl font-bold tracking-tight text-fg">画布</h1>
              <p className="mt-2 max-w-xl text-sm text-fg-muted">把素材、文字和生成步骤连成一条流程，按顺序一键生成。</p>
              <p className="mt-1 text-xs text-fg-subtle">{WORKSPACE_NOTE}</p>
            </div>
            <Button variant="forge" iconLeft={<Plus size={16} />} onClick={() => setCreating(true)}>
              新建画布
            </Button>
          </header>

          <section className="mt-10 space-y-4">
            <h2 className="text-sm font-medium text-fg-muted">最近画布</h2>
            {recent.isPending ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(theme(spacing.60),1fr))] gap-4">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="aspect-[16/12] rounded-lg" />
                ))}
              </div>
            ) : recent.isLoadingError ? (
              <div className="flex items-center gap-3 text-sm text-fg-muted">
                最近画布没加载出来
                <Button size="sm" variant="ghost" iconLeft={<RotateCcw size={13} />} onClick={() => void recent.refetch()}>
                  重试
                </Button>
              </div>
            ) : items.length === 0 ? (
              <EmptyState
                icon={<Workflow size={24} strokeWidth={1.75} />}
                title="还没有画布"
                description="新建一张，把上传的素材、写好的文字和生成步骤连起来。"
                action={
                  // 页头的 forge「新建画布」是本页唯一主按钮，这里用次要样式
                  <Button variant="anvil" iconLeft={<Plus size={16} />} onClick={() => setCreating(true)}>
                    新建画布
                  </Button>
                }
              />
            ) : (
              <>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(theme(spacing.60),1fr))] gap-4">
                  {items.map((item) => (
                    <CanvasCard key={item.id} item={item} />
                  ))}
                </div>
                {recent.data?.hasMore && (
                  <p className="text-xs text-fg-subtle">{sidebarCollapsed ? "全部画布在侧栏" : "全部画布在左侧列表"}</p>
                )}
              </>
            )}
          </section>
          <TemplateLibrarySection
            sectionRef={templatesRef}
            scrollRoot={scrollRef}
            onOpen={(item) => {
              setPreviewNotice(null);
              setPreviewExample(item.is_example);
              setPreviewId(item.id);
            }}
          />
        </div>
        <CreateCanvasDialog open={creating} onOpenChange={setCreating} />
        <TemplatePreviewDialog
          templateId={previewId}
          isExample={previewExample}
          onOpenChange={(open) => {
            if (!open) setPreviewId(null);
          }}
          mode="new"
          notice={previewNotice}
          action={(detail) => (
            // 本弹窗的主操作（C46：首页预览弹窗是唯一用 forge 的模版入口）
            <Button variant="forge" iconLeft={<Plus size={16} />} onClick={() => setInstantiating(detail)}>
              通过模版新建画布
            </Button>
          )}
        />
        <InstantiateDialog
          detail={instantiating}
          onOpenChange={(open) => {
            if (!open) setInstantiating(null);
          }}
          onChanged={setPreviewNotice}
        />
      </div>
    </div>
  );
}
