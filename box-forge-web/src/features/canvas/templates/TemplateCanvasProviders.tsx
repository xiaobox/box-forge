import { useMemo, type ReactNode } from "react";
import type { StoreApi } from "zustand";
import { CanvasEditorContext, CanvasUiContext, type CanvasEditorValue } from "../editor/CanvasEditorContext";
import type { CanvasUiState } from "../editor/canvasUiStore";
import { StaticCanvasStateContext } from "../hooks/useCanvasState";
import { AssetPreviewRefreshContext, AssetPreviewStatusContext } from "../nodes/assetPreviewsContext";
import { ExternalAssetSourceContext, type ExternalAssetSource } from "../nodes/externalAssetSource";
import { StaticAssetPreviews } from "../nodes/StaticAssetPreviews";
import { CanvasDocContext } from "../store/canvasDocContext";
import type { CanvasDocState } from "../store/canvasDocStore";
import { RunInputsVersionContext } from "../store/runInputsVersion";
import type { CanvasAssetPreview as Preview, CanvasState } from "../types";
import { getTemplateAssetText } from "./api";
import { templateAssetTextKey, type TemplateAssetPreviews } from "./useTemplates";

const NO_PREVIEWS: ReadonlyMap<string, Preview> = new Map();

interface Props {
  templateId: string;
  store: StoreApi<CanvasDocState>;
  state: CanvasState;
  editor: CanvasEditorValue;
  ui: StoreApi<CanvasUiState>;
  assets: TemplateAssetPreviews;
  children: ReactNode;
}

/**
 * 模版预览与模版编辑器共用的静态上下文（C49 / C54）：文档仓库由调用方给（预览拒绝写入，编辑器只在本地确认）；
 * 运行状态静态注入（不发 /state）；素材预览走模版示例；完整预览与上游全文从模版接口取（只看）。
 */
export function TemplateCanvasProviders({ templateId, store, state, editor, ui, assets, children }: Props) {
  const source = useMemo<ExternalAssetSource>(
    () => ({
      caption: "模版示例",
      imageMetadataSource: {kind:"template",templateId},
      textSource: (assetId) => ({
        queryKey: templateAssetTextKey(templateId, assetId),
        load: () => getTemplateAssetText(templateId, assetId),
      }),
    }),
    [templateId],
  );
  return (
    <CanvasDocContext.Provider value={store}>
      <RunInputsVersionContext.Provider value={null}>
        <StaticCanvasStateContext.Provider value={state}>
          <CanvasEditorContext.Provider value={editor}>
            <CanvasUiContext.Provider value={ui}>
              <ExternalAssetSourceContext.Provider value={source}>
                <StaticAssetPreviews previews={assets.previews ?? NO_PREVIEWS}>
                  <AssetPreviewRefreshContext.Provider value={assets.refreshExpired}>
                    <AssetPreviewStatusContext.Provider value={assets.status}>{children}</AssetPreviewStatusContext.Provider>
                  </AssetPreviewRefreshContext.Provider>
                </StaticAssetPreviews>
              </ExternalAssetSourceContext.Provider>
            </CanvasUiContext.Provider>
          </CanvasEditorContext.Provider>
        </StaticCanvasStateContext.Provider>
      </RunInputsVersionContext.Provider>
    </CanvasDocContext.Provider>
  );
}
