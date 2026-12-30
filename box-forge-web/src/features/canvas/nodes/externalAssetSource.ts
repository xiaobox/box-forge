import { createContext, useContext } from "react";
import type { ImageMetadataSource } from "../../../shared/hooks/referenceImageMetadata";
import type { AssetTextSource } from "../../library/hooks/useAssetText";

/**
 * 画布之外的素材来源（第 4 批 4a，C48：模版预览）。给了它，画布层里凡是要「按作品 id 再去取」的地方都改从这里取：
 * 完整预览不取生成记录与下载地址（地址用素材预览里的 media_url），只看（不下载、不复制链接、不做同款、不复制全文），
 * 标题用素材名、标题上方一行写 caption；文本全文（完整预览与浮层里的上游全文）走 textSource。
 * 不给（编辑页、只读查看）= 画布内的默认行为，不变。
 */
export interface ExternalAssetSource {
  caption: string;
  imageMetadataSource: ImageMetadataSource;
  textSource: (assetId: string) => AssetTextSource;
}

export const ExternalAssetSourceContext = createContext<ExternalAssetSource | null>(null);

export function useExternalAssetSource(): ExternalAssetSource | null {
  return useContext(ExternalAssetSourceContext);
}
