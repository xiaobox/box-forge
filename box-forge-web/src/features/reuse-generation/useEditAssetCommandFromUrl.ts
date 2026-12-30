import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

export interface EditAssetCommand {
  id: string | undefined;
  /** `?editModel=<model_id>`：入口处已知的源作品模型 hint。gemini-omni 出的片
   *  点「编辑这段视频」应回到 gemini-omni 继续编辑链，而不是被默认编辑模型
   *  （注册表序第一个，万相）截胡。校验与回退在 useVideoEditEntry：hint 不在
   *  我的模型列表 / 非编辑模型（如 veo 产物）时回落默认编辑模型。 */
  modelId: string | undefined;
  key: number;
}

let editAssetCommandSeq = 0;

function nextEditAssetCommandKey() {
  editAssetCommandSeq += 1;
  return editAssetCommandSeq;
}

/**
 * Treat ?editAsset=<asset_id> as a one-shot command, not route state
 * (mirror useReuseCommandFromUrl.ts — same "capture then strip the URL param"
 * shape). Strips ONLY its own params (editAsset / editModel)：「继续编辑」
 * 入口会带着 ?g=<刚完成的 generation> 一起跳过来，g 必须原样保留——丢了它
 * T2VPage 的 displayed 回落 stale queued 快照，提交按钮永远「锻造中…」
 * （2026-07-24 生产实测 bug）。
 *
 * The form stays mounted when users click "编辑这段视频" from within /t2v
 * itself is not a real scenario (the button only appears in Library / Discover
 * detail modals), but a module-level command key still guards against a stale
 * hot query result if the user clicks a second "编辑这段视频" before the first
 * apply effect has settled.
 */
export function useEditAssetCommandFromUrl(): EditAssetCommand {
  const [searchParams, setSearchParams] = useSearchParams();
  const [command, setCommand] = useState<EditAssetCommand>({
    id: undefined,
    modelId: undefined,
    key: 0,
  });

  useEffect(() => {
    const explicit = searchParams.get("editAsset");
    if (!explicit) return;

    setCommand({
      id: explicit,
      modelId: searchParams.get("editModel") ?? undefined,
      key: nextEditAssetCommandKey(),
    });

    const next = new URLSearchParams(searchParams);
    next.delete("editAsset");
    next.delete("editModel");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  return command;
}
