import { VideoMultiShot } from "./VideoMultiShot";
import { VideoNegativePrompt } from "./VideoNegativePrompt";
import { VideoParamChips, type VideoParamsProps } from "./VideoParamChips";
import { VideoReferenceToggles } from "./VideoReferenceToggles";

/** 视频参数整体（画布浮层用）。生成页按自己的段落分别放各部件，不用本组合。 */
export function VideoParams(props: VideoParamsProps) {
  return (
    <div
      className={props.variant === "compact" ? "flex flex-col gap-3" : "flex flex-col gap-4"}
      data-params-variant={props.variant}
    >
      <VideoParamChips {...props} />
      <VideoNegativePrompt {...props} />
      <VideoReferenceToggles {...props} />
      <VideoMultiShot {...props} />
    </div>
  );
}
