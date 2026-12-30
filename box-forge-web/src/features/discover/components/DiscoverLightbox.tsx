import * as Dialog from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import { Copy, Download, Scissors, UserRound, WandSparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getAssetDownloadUrl } from "../../text-to-image/api";
import { downloadAsset, makeAssetFilename } from "../../../lib/downloadAsset";
import {
  AssetViewer,
  Button,
  ExpandableText,
  ForgeDialogCloseButton,
  ParamsDisplay,
  ProjectAttribution,
  PromptDetailAside,
  Tag,
  canExpandText,
  formatTeamAttributionLabel,
  type AssetViewerSibling,
} from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import type { GenerationKind } from "../../../lib/types";
import type { DiscoverItem } from "../types";
import { CanvasSourceRow } from "../../../shared/canvas-source/CanvasSourceRow";
import { FavoriteStar } from "../../favorites/components/FavoriteStar";
import { CollectionPicker } from "../../favorites/components/CollectionPicker";
import { useModelAvailability } from "../../../shared/hooks/useModelAvailability";
import { useVideoEditEntry } from "../../../shared/hooks/useVideoEditEntry";

interface Props {
  item: DiscoverItem;
  onClose: () => void;
  /** 点击标签 chip 时触发（Discover 页接线为「跳转当前标签筛选 + 关闭 lightbox」）。
   *  不传时 chip 纯展示不可点 —— 收藏页复用同一组件天然继承这个默认值。 */
  onSelectTag?: (tag: string) => void;
  /** 点击关键词 chip 时触发（Discover 页接线为「填入搜索框 + 关闭 lightbox」）。
   *  不传时 chip 纯展示不可点 —— mirror onSelectTag 的默认行为。 */
  onSelectKeyword?: (kw: string) => void;
}

export function DiscoverLightbox({ item, onClose, onSelectTag, onSelectKeyword }: Props) {
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const isMine = item.is_mine ?? false;
  const reuseLabel = isMine ? "再次生成" : "做同款";
  const { isModelOffline } = useModelAvailability();
  const modelOffline = isModelOffline(item.model_id);
  const offlineReason = isMine
    ? "这款模型已下架，无法再次生成这件作品"
    : "这款模型已下架，无法做同款";
  const editEntry = useVideoEditEntry();
  const teamName = formatTeamAttributionLabel({
    teamName: item.team_name,
    secondaryTeamName: item.secondary_team_name,
  });
  const teamColor = item.secondary_team_color ?? item.team_color ?? null;

  // 兄弟图导航 internal state(同 AssetPreviewModal 模式):
  // entry asset_id 默认 active,切到兄弟后 lazy 拉那个 sibling 的 download_url。
  // entry 那张始终用 item.display_url 不 refetch。
  const [activeAssetId, setActiveAssetId] = useState(item.asset_id);
  useEffect(() => {
    setActiveAssetId(item.asset_id);
  }, [item.asset_id]);

  const isOnEntry = activeAssetId === item.asset_id;
  const siblingQuery = useQuery({
    queryKey: ["asset-url", activeAssetId],
    queryFn: () => getAssetDownloadUrl(activeAssetId),
    enabled: !isOnEntry,
    staleTime: 30 * 60 * 1000,
  });
  const activeUrl = isOnEntry ? item.display_url : (siblingQuery.data?.download_url ?? "");
  const activeThumbnailUrl = isOnEntry
    ? (item.thumbnail_url ?? null)
    : (siblingQuery.data?.thumbnail_url ?? `/api/v1/assets/${activeAssetId}/thumb`);
  const siblings: AssetViewerSibling[] =
    item.sibling_asset_ids && item.sibling_asset_ids.length > 1
      ? item.sibling_asset_ids.map((aid) => ({
          asset_id: aid,
          thumbnail_url: `/api/v1/assets/${aid}/thumb`,
        }))
      : [];

  // viewer 全屏态镜像(同 AssetPreviewModal 范式):全屏时 Esc 语义是「退出全屏」,
  // 由 AssetViewer 消费,onEscapeKeyDown preventDefault 拦住 Radix 的 dismiss。
  const [viewerFullscreen, setViewerFullscreen] = useState(false);

  // Esc 关 lightbox 的兜底监听。defaultPrevented 时让位:
  // - Radix dismiss 最上层弹层(嵌套的收藏夹 popover 等)时会 preventDefault,
  //   lightbox 不该被连带关掉(双关 bug);
  // - lightbox 自己的 Dialog dismiss 也走 preventDefault + onOpenChange → onClose,
  //   这里 return 避免 onClose 双调。
  // 全屏态由 AssetViewer 在 capture-phase stopImmediatePropagation,事件到不了这层。
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented) return;
      onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const isVideo = item.kind === "video";
  const isDigitalHuman = item.category === "digital_human";
  const canEditVideo = isMine && isVideo && !isDigitalHuman && !!editEntry;
  const categoryLabel = isDigitalHuman ? "数字人" : isVideo ? "视频" : "图像";
  const paramsKind: GenerationKind = isDigitalHuman
    ? "digital_human"
    : isVideo
      ? "text_to_video"
      : "text_to_image";
  const promptCanExpand = canExpandText(item.prompt, 6, 220);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(item.prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard rejected (insecure context / no permission) — silently noop.
    }
  }

  function handleReuse() {
    // category=digital_human → /avatar; image → /t2i; ordinary video → /t2v.
    // 后端 get_generation 跨用户已开放,
    // reconcileReuse 自带「参考图已软删 / model 下线 / param 非法」三档兜底。
    const route = isDigitalHuman ? "/avatar" : item.kind === "image" ? "/t2i" : "/t2v";
    onClose();
    navigate(`${route}?reuse=${item.generation_id}`);
  }

  function handleEditVideo() {
    onClose();
    // editModel hint：gemini-omni 出的片回到 gemini-omni 继续编辑链；
    // 非编辑模型（veo 等）由 useVideoEditEntry 回落默认编辑模型
    navigate(
      `/t2v?editAsset=${item.asset_id}&editModel=${encodeURIComponent(item.model_id)}`,
    );
  }

  async function handleDownload() {
    if (!activeUrl) return;
    try {
      await downloadAsset(
        activeUrl,
        makeAssetFilename({
          modelId: item.model_id,
          isVideo,
          createdAt: item.created_at,
          assetId: activeAssetId,
          url: activeUrl,
        }),
      );
    } catch {
      // Surfacing errors is Task 10+ scope; lightbox stays read-only here.
    }
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-50 bg-bg/85 backdrop-blur-md data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0"
        />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            // 仅全屏时拦下 Radix 的 Esc-dismiss(Esc 留给 AssetViewer 退全屏);
            // 非全屏让 Radix 正常 dismiss → onOpenChange(false) → onClose。
            if (viewerFullscreen) e.preventDefault();
          }}
          /* 与 Library AssetPreviewModal 同款全屏承载层:Content 覆盖视口,
             真实面板居中。这样 Discover/Favorites/Home inspiration 打开详情时
             不再走卡片 FLIP 形变,而是统一成「我的作品」页的中心 fade+zoom。 */
          className="fixed inset-0 z-50 flex items-center justify-center p-4 outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <div className="grid max-h-[92vh] w-full max-w-[1200px] grid-cols-1 gap-6 overflow-y-auto overscroll-contain rounded-2xl bg-surface p-6 shadow-elev-3 lg:max-h-[88vh] lg:grid-cols-[minmax(0,1fr)_360px] lg:overflow-hidden">
            <div className="group relative flex min-h-[60vh] items-center justify-center overflow-hidden rounded-xl bg-bg lg:min-h-[70vh]">
              <AssetViewer
                activeAssetId={activeAssetId}
                activeUrl={activeUrl}
                activeThumbnailUrl={activeThumbnailUrl}
                isVideo={isVideo}
                siblings={siblings}
                onActiveAssetIdChange={setActiveAssetId}
                enableMagnifier={!isVideo}
                enableFullscreen
                onFullscreenChange={setViewerFullscreen}
              />
              {/* Kind tag overlay —— 对齐 Library AssetPreviewModal 的左上角 chip */}
              <span className="pointer-events-none absolute left-3 top-3 z-10">
                <Tag variant={isDigitalHuman ? "forge" : isVideo ? "spark" : "forge"}>
                  {isDigitalHuman && (
                    <UserRound size={12} strokeWidth={2} className="mr-1" />
                  )}
                  {categoryLabel}
                </Tag>
              </span>
            </div>
            {/* 共享侧栏组件负责滚动区域与最大高度。 */}
            <PromptDetailAside
              maxHeightClass="lg:max-h-[calc(88vh-3rem)]"
              header={
                <>
                  <Dialog.Title className="sr-only">作品预览</Dialog.Title>
                  <div className="flex shrink-0 items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {item.author.avatar_url ? (
                        <img
                          src={item.author.avatar_url}
                          alt={`${item.author.name} 的头像`}
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 shrink-0 rounded-full ring-1 ring-fg/10"
                        />
                      ) : (
                        <div
                          className="h-9 w-9 shrink-0 rounded-full bg-surface-2"
                          aria-hidden
                        />
                      )}
                      <span className="min-w-0 truncate text-sm text-fg">
                        {item.author.name}
                      </span>
                    </div>
                    <Dialog.Close asChild>
                      <ForgeDialogCloseButton />
                    </Dialog.Close>
                  </div>
                  <div
                    role="group"
                    aria-label="作品操作"
                    className="mt-3 flex shrink-0 flex-wrap items-center justify-end gap-2"
                  >
                    <FavoriteStar
                      assetId={activeAssetId}
                      favoriteCount={
                        activeAssetId === item.asset_id ? item.favorite_count : undefined
                      }
                      showCount
                      variant="modal"
                    />
                    <CollectionPicker assetId={activeAssetId} />
                  </div>
                  <div className="mt-4 shrink-0 space-y-1">
                    <p className="text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
                      模型
                    </p>
                    <p className="font-mono text-sm text-fg">{item.model_id}</p>
                  </div>
                  {item.project_name && (
                    <ProjectAttribution
                      project={{
                        id: item.project_id ?? undefined,
                        name: item.project_name,
                        color: item.project_color ?? null,
                        iconUrl: item.project_icon_url,
                      }}
                      team={teamName ? { name: teamName, color: teamColor } : null}
                    />
                  )}
                  {item.canvas_ref && <CanvasSourceRow source={item.canvas_ref} onOpen={onClose} />}
                  {item.auto_tags && item.auto_tags.length > 0 && (
                    <div className="mt-4 shrink-0 space-y-1.5">
                      <p className="text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
                        标签
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {item.auto_tags.map((tag) =>
                          onSelectTag ? (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => onSelectTag(tag)}
                              className="rounded-full transition-opacity duration-instant hover:opacity-80"
                            >
                              <Tag variant="neutral">{tag}</Tag>
                            </button>
                          ) : (
                            <Tag key={tag} variant="neutral">
                              {tag}
                            </Tag>
                          ),
                        )}
                      </div>
                    </div>
                  )}
                  {item.keywords && item.keywords.length > 0 && (
                    <div className="mt-4 shrink-0 space-y-1.5">
                      <p className="text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
                        关键词
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {item.keywords.map((kw) =>
                          onSelectKeyword ? (
                            <button
                              key={kw}
                              type="button"
                              onClick={() => onSelectKeyword(kw)}
                              className="rounded-full transition-opacity duration-instant hover:opacity-80"
                            >
                              <Tag variant="neutral">{kw}</Tag>
                            </button>
                          ) : (
                            <Tag key={kw} variant="neutral">
                              {kw}
                            </Tag>
                          ),
                        )}
                      </div>
                    </div>
                  )}
                  {item.caption && (
                    <div className="mt-4 shrink-0 space-y-1">
                      <p className="text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
                        画面
                      </p>
                      <p className="text-sm italic leading-relaxed text-fg-muted">
                        {item.caption}
                      </p>
                    </div>
                  )}
                </>
              }
              promptLabel={
                <p className="mt-4 shrink-0 text-2xs font-semibold uppercase tracking-[0.16em] text-fg-subtle">
                  提示词
                </p>
              }
              promptBodyClassName={cx("mt-1 pr-1", promptCanExpand && "min-h-[11rem]")}
              promptBody={
                <ExpandableText
                  text={item.prompt}
                  collapsedLines={6}
                  expandThreshold={220}
                  expandLabel="展开全文"
                  collapseLabel="收起全文"
                  textClassName="text-sm leading-relaxed text-fg"
                />
              }
              beforeFooter={
                /* 跨用户复用 2026-05-28 起放开;seed 仍不高亮 —— 让 chip 平铺即可,
                  避免暗示「seed 必复现」(上游模型并不全部消费 seed)。 */
                <div className="mt-4 shrink-0">
                  <ParamsDisplay
                    params={item.params}
                    highlightSeed={false}
                    kind={paramsKind}
                  />
                </div>
              }
              footer={
                <div className="mt-4 shrink-0 border-t border-border/30 pt-4">
                  <div className="flex flex-col gap-2">
                    <Button
                      variant="forge"
                      size="lg"
                      className="w-full justify-center"
                      onClick={handleReuse}
                      disabled={modelOffline}
                      title={modelOffline ? offlineReason : undefined}
                      iconLeft={<WandSparkles size={16} strokeWidth={1.75} />}
                    >
                      {reuseLabel}
                    </Button>
                    {canEditVideo && (
                      <Button
                        variant="anvil"
                        size="lg"
                        className="w-full justify-center"
                        onClick={handleEditVideo}
                        iconLeft={<Scissors size={16} strokeWidth={1.75} />}
                      >
                        编辑这段视频
                      </Button>
                    )}
                    <div className="flex gap-2">
                      <Button
                        variant="anvil"
                        onClick={handleCopy}
                        className="flex-1 justify-center"
                        iconLeft={<Copy size={14} strokeWidth={1.75} />}
                      >
                        {copied ? "已复制" : "复制提示词"}
                      </Button>
                      <Button
                        variant="forge"
                        onClick={handleDownload}
                        className="flex-1 justify-center"
                        iconLeft={<Download size={14} strokeWidth={1.75} />}
                      >
                        下载
                      </Button>
                    </div>
                  </div>
                </div>
              }
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
