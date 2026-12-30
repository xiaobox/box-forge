import { MultiShotEditor } from "./MultiShotEditor";
import type { MultiShotState } from "../types";
import type { VideoParamsProps } from "./VideoParamChips";

/** 多镜头自定义：只在 supports_multi_shot 的模型出现。sectionIndex 由生成页按段落顺序传入，画布不传。 */
export function VideoMultiShot({ model, value, onChange, variant, sectionIndex = "" }: VideoParamsProps & { sectionIndex?: string }) {
  if (model.supports_multi_shot !== true) return null;
  const ms = value.multiShot;
  const patch = (next: Partial<MultiShotState>) => onChange({ ...value, multiShot: { ...ms, ...next } });
  return (
    <MultiShotEditor
      show={ms.show}
      setShow={(show) => patch({ show })}
      enabled={ms.enabled}
      setEnabled={(enabled) => patch({ enabled })}
      shots={ms.shots}
      setShots={(shots) => patch({ shots })}
      totalDuration={Number(value.params.duration ?? 5)}
      sectionIndex={sectionIndex}
      variant={variant}
    />
  );
}
