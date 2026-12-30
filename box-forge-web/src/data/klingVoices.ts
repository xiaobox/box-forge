// 可灵 Kling-Avatar TTS 音色列表。
// 真源：klingai.com 语音合成文档「音色试听」表（docs.qingque.cn 官方音色表，
// 2026-06-03 Chrome 截图核对）。命名规范：音色名称 / 音色ID(voice_id) / 语种。
//
// 实证：2026-06-03 全量 TTS audit 后，仅暴露 API 接受的 voice_id + language 组合。
// 英文音色必须与 voice_language=en 配套发送；表格里部分试听样本是 wav。

export const VOICE_CATEGORIES = [
  "少男", "少女", "男青年", "女青年", "儿童", "中年", "老人", "方言", "职业",
] as const;
export type VoiceCategory = (typeof VOICE_CATEGORIES)[number];

export interface KlingVoice {
  id: string; // voice_id
  name: string; // 显示名
  language: "zh" | "en";
  category: VoiceCategory;
  /** 静态素材 key。默认等于 id；英文共用 id 时用 en/<id> 避免覆盖中文试听/头像。 */
  assetKey?: string;
  /** 试听样本扩展名。默认 mp3；表格里部分试听是 wav。 */
  sampleExt?: "mp3" | "wav";
  /** 卡片辅助说明；主要给英文音色补上辨识信息。 */
  description?: string;
}

export const KLING_VOICES: KlingVoice[] = [
  // —— 中文（普通话）——
  { id: "genshin_vindi2", name: "阳光少年", language: "zh", category: "少男" },
  { id: "zhinen_xuesheng", name: "懂事小弟", language: "zh", category: "少男" },
  { id: "tiyuxi_xuedi", name: "运动少年", language: "zh", category: "少男" },
  { id: "ai_shatang", name: "青春少女", language: "zh", category: "少女" },
  { id: "genshin_klee2", name: "温柔小妹", language: "zh", category: "少女" },
  { id: "genshin_kirara", name: "元气少女", language: "zh", category: "少女" },
  { id: "ai_kaiya", name: "阳光男生", language: "zh", category: "男青年" },
  { id: "tiexin_nanyou", name: "幽默小哥", language: "zh", category: "男青年" },
  { id: "ai_chenjiahao_712", name: "文艺小哥", language: "zh", category: "男青年" },
  { id: "girlfriend_1_speech02", name: "甜美邻家", language: "zh", category: "女青年" },
  { id: "chat1_female_new-3", name: "温柔姐姐", language: "zh", category: "女青年" },
  { id: "girlfriend_2_speech02", name: "职场女青", language: "zh", category: "女青年" },
  { id: "cartoon-boy-07", name: "活泼男童", language: "zh", category: "儿童" },
  { id: "cartoon-girl-01", name: "俏皮女童", language: "zh", category: "儿童" },
  { id: "ai_huangyaoshi_712", name: "稳重老爸", language: "zh", category: "中年" },
  { id: "you_pingjing", name: "温柔妈妈", language: "zh", category: "中年" },
  { id: "ai_laoguowang_712", name: "严肃上司", language: "zh", category: "中年" },
  { id: "chengshu_jiejie", name: "优雅贵妇", language: "zh", category: "中年" },
  { id: "zhuxi_speech02", name: "慈祥爷爷", language: "zh", category: "老人" },
  { id: "uk_oldman3", name: "唠叨爷爷", language: "zh", category: "老人" },
  { id: "laopopo_speech02", name: "唠叨奶奶", language: "zh", category: "老人" },
  { id: "heainainai_speech02", name: "和蔼奶奶", language: "zh", category: "老人" },
  // —— 中文（方言）——
  { id: "dongbeilaotie_speech02", name: "东北老铁", language: "zh", category: "方言" },
  { id: "chongqingxiaohuo_speech02", name: "重庆小伙", language: "zh", category: "方言" },
  { id: "chuanmeizi_speech02", name: "四川妹子", language: "zh", category: "方言" },
  { id: "chaoshandashu_speech02", name: "潮汕大叔", language: "zh", category: "方言" },
  { id: "ai_taiwan_man2_speech02", name: "台湾男生", language: "zh", category: "方言" },
  { id: "xianzhanggui_speech02", name: "西安掌柜", language: "zh", category: "方言" },
  { id: "tianjinjiejie_speech02", name: "天津姐姐", language: "zh", category: "方言" },
  // —— 中文（特色 / 职业）——
  { id: "diyinnansang_DB_CN_M_04-v2", name: "新闻播报男", language: "zh", category: "职业", sampleExt: "wav" },
  { id: "yizhipiannan-v1", name: "译制片男", language: "zh", category: "职业", sampleExt: "wav" },
  { id: "guanxiaofang-v2", name: "元气少女(2)", language: "zh", category: "少女", sampleExt: "wav" },
  { id: "tianmeixuemei-v1", name: "撒娇女友", language: "zh", category: "少女", sampleExt: "wav" },
  { id: "daopianyansang-v1", name: "刀片烟嗓", language: "zh", category: "女青年", sampleExt: "wav" },
  { id: "mengwa-v1", name: "乖巧正太", language: "zh", category: "儿童", sampleExt: "wav" },
  // —— 英文（TTS audit 通过 25 条；UI 不分类，category 仅占位）——
  { id: "genshin_vindi2", name: "Sunny", language: "en", category: "少男", assetKey: "en/genshin_vindi2", description: "明亮少年感" },
  { id: "zhinen_xuesheng", name: "Sage", language: "en", category: "少男", assetKey: "en/zhinen_xuesheng", description: "沉稳学生感" },
  { id: "AOT", name: "Ace", language: "en", category: "男青年", assetKey: "en/AOT", description: "自信成年声线" },
  { id: "ai_shatang", name: "Blossom", language: "en", category: "少女", assetKey: "en/ai_shatang", description: "柔和甜美女声" },
  { id: "genshin_klee2", name: "Peppy", language: "en", category: "少女", assetKey: "en/genshin_klee2", description: "轻快活泼少女" },
  { id: "genshin_kirara", name: "Dove", language: "en", category: "少女", assetKey: "en/genshin_kirara", description: "轻柔亲和女声" },
  { id: "ai_kaiya", name: "Shine", language: "en", category: "男青年", assetKey: "en/ai_kaiya", description: "清亮青年男声" },
  { id: "oversea_male1", name: "Anchor", language: "en", category: "男青年", assetKey: "en/oversea_male1", description: "播报感男声" },
  { id: "ai_chenjiahao_712", name: "Lyric", language: "en", category: "男青年", assetKey: "en/ai_chenjiahao_712", description: "温暖叙事男声" },
  { id: "girlfriend_4_speech02", name: "Melody", language: "en", category: "女青年", assetKey: "en/girlfriend_4_speech02", description: "柔和旋律感女声" },
  { id: "chat1_female_new-3", name: "Tender", language: "en", category: "女青年", assetKey: "en/chat1_female_new-3", description: "温柔轻声女声" },
  { id: "chat_0407_5-1", name: "Siren", language: "en", category: "女青年", assetKey: "en/chat_0407_5-1", description: "清晰有吸引力" },
  { id: "cartoon-boy-07", name: "Zippy", language: "en", category: "儿童", assetKey: "en/cartoon-boy-07", description: "活力男童声线" },
  { id: "uk_boy1", name: "Bud", language: "en", category: "儿童", assetKey: "en/uk_boy1", description: "英式男童声线" },
  { id: "cartoon-girl-01", name: "Sprite", language: "en", category: "儿童", assetKey: "en/cartoon-girl-01", description: "灵动女童声线" },
  { id: "PeppaPig_platform", name: "Candy", language: "en", category: "儿童", assetKey: "en/PeppaPig_platform", description: "甜美卡通声线" },
  { id: "ai_huangzhong_712", name: "Beacon", language: "en", category: "中年", assetKey: "en/ai_huangzhong_712", description: "成熟厚实男声" },
  { id: "ai_huangyaoshi_712", name: "Rock", language: "en", category: "中年", assetKey: "en/ai_huangyaoshi_712", description: "稳重成熟男声" },
  { id: "ai_laoguowang_712", name: "Titan", language: "en", category: "中年", assetKey: "en/ai_laoguowang_712", description: "低沉权威男声" },
  { id: "chengshu_jiejie", name: "Grace", language: "en", category: "中年", assetKey: "en/chengshu_jiejie", description: "优雅成熟女声" },
  { id: "you_pingjing", name: "Helen", language: "en", category: "中年", assetKey: "en/you_pingjing", description: "平静叙事女声" },
  { id: "calm_story1", name: "Lore", language: "en", category: "中年", assetKey: "en/calm_story1", description: "故事讲述声线" },
  { id: "uk_man2", name: "Crag", language: "en", category: "中年", assetKey: "en/uk_man2", description: "英式成年男声" },
  { id: "laopopo_speech02", name: "Prattle", language: "en", category: "老人", assetKey: "en/laopopo_speech02", description: "年长女性声线" },
  { id: "heainainai_speech02", name: "Hearth", language: "en", category: "老人", assetKey: "en/heainainai_speech02", description: "温暖年长女声" },
];

export function getKlingVoiceName(
  voiceId: string,
  language?: "zh" | "en",
): string | undefined {
  const scoped = language
    ? KLING_VOICES.find((v) => v.id === voiceId && v.language === language)
    : undefined;
  return scoped?.name ?? KLING_VOICES.find((v) => v.id === voiceId)?.name;
}
