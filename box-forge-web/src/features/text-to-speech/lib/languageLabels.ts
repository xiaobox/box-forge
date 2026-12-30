/**
 * TTS 语种下拉的中文标签映射。上游值取自 qwen `_QWEN_LANGUAGES`（英文单词，首字母大写）
 * 与 minimax `_MINIMAX_LANGUAGE_BOOST`（同款英文单词 + "auto"/"Chinese,Yue"）。
 * 未命中的值原样显示，不阻塞新语种上线。
 */
const LANGUAGE_LABELS: Record<string, string> = {
  chinese: "中文",
  "chinese,yue": "粤语",
  english: "英语",
  arabic: "阿拉伯语",
  russian: "俄语",
  spanish: "西班牙语",
  french: "法语",
  portuguese: "葡萄牙语",
  german: "德语",
  turkish: "土耳其语",
  dutch: "荷兰语",
  ukrainian: "乌克兰语",
  vietnamese: "越南语",
  indonesian: "印尼语",
  japanese: "日语",
  italian: "意大利语",
  korean: "韩语",
  thai: "泰语",
  polish: "波兰语",
  romanian: "罗马尼亚语",
  greek: "希腊语",
  czech: "捷克语",
  finnish: "芬兰语",
  hindi: "印地语",
  bulgarian: "保加利亚语",
  danish: "丹麦语",
  hebrew: "希伯来语",
  malay: "马来语",
  persian: "波斯语",
  slovak: "斯洛伐克语",
  swedish: "瑞典语",
  croatian: "克罗地亚语",
  filipino: "菲律宾语",
  hungarian: "匈牙利语",
  norwegian: "挪威语",
  slovenian: "斯洛文尼亚语",
  catalan: "加泰罗尼亚语",
  nynorsk: "新挪威语",
  tamil: "泰米尔语",
  afrikaans: "南非荷兰语",
};

export function isAutoLanguage(value: string): boolean {
  return value.trim().toLowerCase() === "auto";
}

export function languageLabel(value: string): string {
  if (isAutoLanguage(value)) return "自动识别";
  return LANGUAGE_LABELS[value.toLowerCase()] ?? value;
}
