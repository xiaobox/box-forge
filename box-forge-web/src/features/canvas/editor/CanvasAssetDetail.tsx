import * as Dialog from "@radix-ui/react-dialog";
import { Download, PenLine } from "lucide-react";
import { useState } from "react";
import { downloadAsset, makeAssetFilename } from "../../../lib/downloadAsset";
import type { GenerationKind } from "../../../lib/types";
import { AssetMediaPane } from "../../../shared/asset-media/AssetMediaPane";
import { formatTimestamp } from "../../../shared/asset-media/formatTimestamp";
import { PromptCopyButton } from "../../../shared/asset-media/PromptCopyButton";
import { useActiveAsset } from "../../../shared/asset-media/useActiveAsset";
import {
  Button,
  ExpandableText,
  ForgeDialogCloseButton,
  ParamsDisplay,
  PromptDetailAside,
  Tag,
  canExpandText,
} from "../../../shared/components/forge";
import { cx } from "../../../shared/components/forge/utils";
import { CollectionPicker } from "../../favorites/components/CollectionPicker";
import { FavoriteStar } from "../../favorites/components/FavoriteStar";
import type { AssetTextSource } from "../../library/hooks/useAssetText";
import { Hint } from "../components/Hint";
import { MEDIA_LABEL } from "../lib/nodeRegistry";
import type { Media } from "../types";

/** 生成作品的信息：模型名由调用方换算好（workModelName：哪里都找不到为 null，两边都取不到为 undefined 不显示）。 */
export interface CanvasDetailWork {
  kind: GenerationKind;
  /** 原始模型编号：只用来给下载文件命名，不显示。 */
  modelId: string;
  modelName: string | null | undefined;
  prompt: string;
  params: Record<string, unknown> | null;
  createdAt: string;
  favoriteCount: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  assetId: string;
  media: Media;
  url: string;
  thumbnailUrl: string | null;
  /** Display-only JPEG preview; downloads still use the original asset URL. */
  imagePreviewUrl?: string | null;
  urlError?: string | null;
  /** 同一次生成的全部结果（含它自己），多张时左右翻。 */
  siblings?: readonly string[];
  durationSeconds?: number | null;
  textExcerpt?: string | null;
  charCount?: number | null;
  textSource?: AssetTextSource | null;
  /** 标题：节点名 / 文件名 / 示例名；为空时用作品类型名。 */
  title: string | null;
  /** 标题上方一行说明（「上传的素材」「模版示例」）。 */
  caption?: string | null;
  /** 生成作品的提示词、参数、模型、时间；上传的素材、示例、取不到生成记录的作品为空。 */
  work: CanvasDetailWork | null;
  /** 只看：播放器菜单不带下载，文本不给「复制全文」。 */
  viewOnly: boolean;
  /** 给「下载到本地」（文本没有下载，用面板里的「复制全文」）。 */
  downloadable: boolean;
  /** 下载用的文件名（上传的素材用原文件名）；不给时按作品规则命名。 */
  downloadName?: string | null;
  /** 「在画布上修改」：回到产出它的节点；为空时不显示。missing = 节点已经不在画布上。 */
  edit: { onEdit: () => void; missing: boolean } | null;
}

function kindName(kind: GenerationKind | undefined, media: Media): string {
  if (kind === "digital_human") return "数字人";
  if (kind === "text_to_speech") return "语音";
  return MEDIA_LABEL[media];
}

/**
 * 画布自己的作品详情（D8，2026-10-07）：左侧是与「我的作品」共用的媒体展示，右侧信息与操作按画布的逻辑来——
 * 问题回到画布上改：主按钮「在画布上修改」（关掉详情、选中产出它的节点并打开浮层），另有「下载到本地」、提示词「复制」、收藏；
 * 不给跳到生成页的「再次生成 / 做同款」「编辑这段视频」，也不给「复制下载链接」。开合 180ms 中心淡入加缩放，点面板外关闭。
 */
export function CanvasAssetDetail({
  open,
  onClose,
  assetId,
  media,
  url,
  thumbnailUrl,
  urlError = null,
  imagePreviewUrl,
  siblings,
  durationSeconds = null,
  textExcerpt = null,
  charCount = null,
  textSource = null,
  title,
  caption = null,
  work,
  viewOnly,
  downloadable,
  downloadName = null,
  edit,
}: Props) {
  const active = useActiveAsset({ open, assetId, url, thumbnailUrl, urlError, durationSeconds, siblingAssetIds: siblings });
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  // 全屏时 Esc 只退出全屏（由媒体展示里的查看器处理），不关详情；关上时清掉，免得下次打开 Esc 失灵
  const [fullscreen, setFullscreen] = useState(false);
  // 左右翻到另一件：清掉上一件的下载错误（在渲染中按上一次看的那件比对）
  const [errorFor, setErrorFor] = useState(active.assetId);
  if (errorFor !== active.assetId) {
    setErrorFor(active.assetId);
    setDownloadError(null);
  }
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setFullscreen(false);
  }

  const kind = work?.kind;
  const name = kindName(kind, media);
  const heading = title || name;
  // 语音、文本不接收藏（与「我的作品」同一口径：收藏页只收图片和视频）
  const favoritable = work !== null && (media === "image" || media === "video");
  const canDownload = downloadable && media !== "text";
  const promptCanExpand = work ? canExpandText(work.prompt, 6, 220) : false;

  async function handleDownload() {
    if (!active.url) return;
    setDownloadError(null);
    setDownloading(true);
    try {
      await downloadAsset(
        active.url,
        downloadName ??
          makeAssetFilename({
            modelId: work?.modelId ?? "canvas",
            isVideo: media === "video",
            createdAt: work?.createdAt ?? new Date().toISOString(),
            assetId: active.assetId,
            url: active.url,
          }),
      );
    } catch {
      // 出错原因（如「403 Forbidden」）不给用户看：只说下载没成、可以再试
      setDownloadError("下载失败，请稍后重试");
    } finally {
      setDownloading(false);
    }
  }

  const editButton = edit && (
    <Button
      variant="anvil"
      size="lg"
      className="w-full justify-center"
      disabled={edit.missing}
      onClick={edit.onEdit}
      iconLeft={<PenLine size={16} strokeWidth={1.75} />}
    >
      在画布上修改
    </Button>
  );
  const showFooter = Boolean(edit) || canDownload || Boolean(active.urlError);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/85 backdrop-blur-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            if (fullscreen) e.preventDefault();
          }}
          // 整屏容器从中心淡入加缩放；点到面板外的空白（落在容器自身）关闭
          className="fixed inset-0 z-50 flex items-center justify-center p-4 outline-none sm:p-6 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <div className="grid max-h-[92vh] w-full max-w-7xl grid-cols-1 gap-6 overflow-y-auto overscroll-contain rounded-2xl bg-surface p-6 shadow-elev-3 lg:max-h-[88vh] lg:grid-cols-[minmax(0,1fr)_theme(spacing.96)] lg:overflow-hidden">
            <AssetMediaPane
              media={media}
              categoryLabel={name}
              digitalHuman={kind === "digital_human"}
              entryAssetId={assetId}
              active={imagePreviewUrl && media === "image" ? { ...active, url: imagePreviewUrl } : active}
              viewOnly={viewOnly}
              textExcerpt={textExcerpt}
              charCount={charCount}
              textSource={textSource}
              onFullscreenChange={setFullscreen}
            />
            <PromptDetailAside
              maxHeightClass="lg:max-h-[calc(88vh-3rem)]"
              header={
                <>
                  <div className="flex shrink-0 items-start justify-between gap-3">
                    <div className="min-w-0">
                      {caption && <p className="mb-2 text-2xs font-semibold text-fg-subtle">{caption}</p>}
                      <Dialog.Title title={heading} className="truncate font-display text-lg font-bold tracking-tight text-fg">
                        {heading}
                      </Dialog.Title>
                      {work && (
                        <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-fg-muted">
                          {work.modelName !== undefined && (
                            <>
                              <span className="truncate">{work.modelName ?? "这款模型现在用不了"}</span>
                              <span aria-hidden className="text-fg-subtle">·</span>
                            </>
                          )}
                          <span className="whitespace-nowrap tabular-nums">{formatTimestamp(work.createdAt)}</span>
                        </p>
                      )}
                    </div>
                    <Dialog.Close asChild>
                      <ForgeDialogCloseButton aria-label="关闭预览" />
                    </Dialog.Close>
                  </div>
                  {favoritable && (
                    <div role="group" aria-label="作品操作" className="mt-3 flex shrink-0 flex-wrap items-center justify-end gap-2">
                      <FavoriteStar
                        assetId={active.assetId}
                        favoriteCount={active.isOnEntry ? work.favoriteCount : undefined}
                        showCount
                        variant="modal"
                      />
                      <CollectionPicker assetId={active.assetId} />
                    </div>
                  )}
                </>
              }
              promptLabel={
                work ? (
                  <div className="mt-6 flex shrink-0 items-center justify-between">
                    <p className="text-2xs font-semibold text-fg-subtle">{kind === "text_to_speech" ? "合成文本" : "提示词"}</p>
                    <PromptCopyButton text={work.prompt} />
                  </div>
                ) : null
              }
              promptBodyClassName={
                work ? cx("mt-2 rounded-md bg-surface-2/40", promptCanExpand ? "min-h-[11rem]" : "min-h-[4.5rem]") : undefined
              }
              promptBody={
                work ? (
                  <ExpandableText
                    text={work.prompt}
                    collapsedLines={6}
                    expandThreshold={220}
                    expandLabel="展开全文"
                    collapseLabel="收起全文"
                    className="px-3 py-2.5"
                    textClassName="text-sm leading-relaxed text-fg"
                  />
                ) : null
              }
              beforeFooter={
                work ? (
                  <div className="mt-5 shrink-0">
                    <ParamsDisplay params={work.params} kind={work.kind} />
                  </div>
                ) : null
              }
              footer={
                showFooter ? (
                  <div data-canvas-detail-actions className="mt-4 flex shrink-0 flex-col gap-2 border-t border-border/30 pt-4">
                    {downloadError && <Tag variant="error">{downloadError}</Tag>}
                    {active.urlError && <Tag variant="error">{active.urlError}</Tag>}
                    {edit?.missing ? (
                      <Hint label="这个节点已经不在画布上了">
                        <span className="flex">{editButton}</span>
                      </Hint>
                    ) : (
                      editButton
                    )}
                    {canDownload && (
                      <Button
                        variant="anvil"
                        size="md"
                        className="w-full justify-center"
                        loading={downloading}
                        onClick={handleDownload}
                        disabled={active.isResolving || Boolean(active.urlError)}
                        iconLeft={!downloading ? <Download size={16} strokeWidth={1.75} /> : undefined}
                      >
                        {active.isResolving ? "准备下载链接…" : downloading ? "下载中…" : "下载到本地"}
                      </Button>
                    )}
                  </div>
                ) : null
              }
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
