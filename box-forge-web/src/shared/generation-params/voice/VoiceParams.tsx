import type { ParamsComponentProps, VoiceParamsValue } from "../types";
import { VoiceAdvancedSection } from "./VoiceAdvancedSection";
import { VoiceCanvasFields } from "./VoiceCanvasFields";
import { VoicePerformanceSection } from "./VoicePerformanceSection";
import { VoiceSourceSection } from "./VoiceSourceSection";

export type VoiceParamsProps =
  | (ParamsComponentProps<VoiceParamsValue> & { variant: "page"; scope?: "page" })
  | (ParamsComponentProps<VoiceParamsValue> & { scope: "canvas" });

/**
 * 语音参数。page：音色 / 表现 / 高级区三个部件的字段，不带外壳（Fragment）；语音生成页按自己的段落
 * （section 编号、「高级设置」折叠卡片与其展开状态）分别放这三个部件，同视频页，不用本组合。
 * canvas：画布语音节点只露音色、声音要求、语速、语言（spec §6.3）。
 */
export function VoiceParams(props: VoiceParamsProps) {
  const { model, value, onChange } = props;
  const tts = model.tts;
  if (!tts) return null;
  if (props.scope === "canvas") {
    return <VoiceCanvasFields model={model} tts={tts} value={value} onChange={onChange} variant={props.variant} />;
  }
  return (
    <>
      <VoiceSourceSection model={model} tts={tts} value={value} onChange={onChange} />
      <VoicePerformanceSection tts={tts} value={value} onChange={onChange} />
      <VoiceAdvancedSection model={model} tts={tts} value={value} onChange={onChange} />
    </>
  );
}
