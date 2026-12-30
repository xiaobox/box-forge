/**
 * 运行前检查的问题码全集（后端 app/canvas/problems.py PROBLEM_CODES 对拍）。
 * 给用户看的话以后端 message 为准（带节点名、张数等具体值）；这里只是后端没给时的兜底，不带占位。
 */
export const PROBLEM_COPY = {
  node_missing: "这个节点已经不在了",
  model_missing: "请先选择模型",
  model_offline: "这个模型已下线，请换一个模型",
  model_no_permission: "你当前无权使用这个模型，请换一个模型",
  model_needs_images: "这个模型需要参考图，请接入图片或换一个模型",
  model_no_images: "这个模型不接收图片，请移除图片或换一个支持看图 / 参考图的模型",
  model_no_video: "这个模型不能看视频，请移除视频或换一个能看视频的模型",
  mode_unsupported: "当前模型不支持这种输入模式，请切换",
  prompt_missing: "请填写提示词，或连入文字",
  prompt_too_long: "提示词超过当前模型的上限",
  text_missing: "朗读文本不能为空",
  voice_missing: "请选择音色",
  param_invalid: "有一项参数当前模型不支持，请重新选择",
  seed_invalid: "随机种子不符合要求",
  negative_prompt_too_long: "反向提示词超过上限",
  shots_invalid: "分镜设置不完整",
  first_missing: "请放入首帧",
  last_missing: "这个模型要求尾帧，请放入尾帧",
  images_too_many: "图片数量超过当前模型的上限，请移除多余的",
  images_too_few: "参考图数量不够",
  ref_media_missing: "请至少放入 1 张参考图或 1 段参考视频",
  ref_video_unsupported: "这个模型不接收参考视频，请移除视频或换一个模型",
  edit_video_missing: "请放入要编辑的视频",
  video_duration: "这段视频的时长不符合要求",
  overflow_pending: "有放不下的素材，请移除或切换输入模式",
  ref_invalid: "提示词里有失效的引用，请删除或重新选择",
  input_empty: "上游还没有内容",
  input_unavailable: "素材已删除或不可用，请重新选择",
  upstream_not_ready: "先生成上游节点",
  upstream_stale: "上游的输入已变化，先重新生成它",
  request_invalid: "这组设置当前模型不接受，请调整后再试",
  nothing_to_run: "画布上还没有生成节点",
  upstream_failed: "上游没有生成成功，这次没有执行",
} as const satisfies Record<string, string>;

export type ProblemCode = keyof typeof PROBLEM_COPY;

export const PROBLEM_CODES = Object.keys(PROBLEM_COPY) as ProblemCode[];

/**
 * 按码取兜底中文；未知码（例如生成服务的错误码）返回 undefined，交给调用方换别的词条。
 * 只认自有键：toString、constructor 这类原型上的名字不当成问题码。
 */
export function problemFallback(code: string): string | undefined {
  return Object.hasOwn(PROBLEM_COPY, code) ? PROBLEM_COPY[code as ProblemCode] : undefined;
}
