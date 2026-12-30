type Category = "提示" | "模型" | "工坊" | "彩蛋";

interface Trivia {
  category: Category;
  text: string;
}

export const trivia: Trivia[] = [
  // 提示 (15)
  { category: "提示", text: "中文 prompt 用名词堆叠比形容词更准。" },
  { category: "提示", text: "镜头术语（中景 / 推近 / 鸟瞰）比抽象描述更可控。" },
  { category: "提示", text: "光线词汇（黄金时刻 / 体积光 / 顶光）能稳定氛围。" },
  { category: "提示", text: "negative prompt 留白时模型自由度高，过满则呆板。" },
  { category: "提示", text: "重复 2-3 个核心主题词比一次说太多更稳。" },
  { category: "提示", text: "材质词（金属 / 织物 / 玻璃 / 皮革）比颜色更影响质感。" },
  { category: "提示", text: "构图三件套：景别 + 角度 + 主体位置。" },
  { category: "提示", text: "视频 prompt 加运镜描述（慢推 / 平摇 / 升降）效果更好。" },
  { category: "提示", text: "想要电影感先说参考片名 / 摄影师，再描述镜头。" },
  { category: "提示", text: '颜色用 hex 比说“红色”准；说“色相”比说“颜色”专业。' },
  { category: "提示", text: "把同一个 prompt 跑 4 张挑一张，比改 prompt 重抽更划算。" },
  { category: "提示", text: 'concept art 类用“unfinished sketch / paint over”能避免过精。' },
  { category: "提示", text: '动作类用“mid-action / motion blur / dynamic”比“running”更生动。' },
  { category: "提示", text: "做角色立绘前先固定光源和镜头角度，再换姿态。" },
  { category: "提示", text: '想要“高级感”试试低饱和 + 高对比 + 单光源。' },

  // 模型 (12)
  { category: "模型", text: "Veo 3.1 在 16:9 下支持 1080p；9:16 上限 720p。" },
  { category: "模型", text: "Seedance 2.0 参考图生视频一次最多能喂 9 张参考图。" },
  { category: "模型", text: "Kling v3 用 mode=pro 切到 1080P；mode=std 是 720P。" },
  { category: "模型", text: "gpt-image-2 支持任意分辨率，宽高都得是 16 的倍数。" },
  { category: "模型", text: "海螺 2.3 的 10s 视频只支持 768P 分辨率。" },
  { category: "模型", text: "Qwen-Image 一次只出 1 张，n 参数对它无效。" },
  { category: "模型", text: "豆包 Seedream 4.5 用 size=2K / 4K 比像素值更稳。" },
  { category: "模型", text: "万相 2.6 T2V 必传 size，可填到 1920x1080。" },
  { category: "模型", text: "Veo 3.1 必须传 generate_audio，true 会带音轨但更慢。" },
  { category: "模型", text: "Flux 系列以美学见长，但 prompt 理解逊于 gpt-image。" },
  { category: "模型", text: "Nano Banana Pro（gemini-3-pro-image）是 Google 的 image 旗舰。" },
  { category: "模型", text: "kling-v3 一个 model id 走 t2v / i2v / motion_control 三种模式。" },

  // 工坊 (8)
  { category: "工坊", text: "好的视觉是反复试错的副产物。 —— 某位老美术" },
  { category: "工坊", text: "AI 出图不是替你画，是替你试错——多挑少改。" },
  { category: "工坊", text: "把画面缩到图标大小，再看一眼主体是否清晰。" },
  { category: "工坊", text: "工坊里最贵的工具不是炉子，是审美。" },
  { category: "工坊", text: "概念艺术家说：'好的草图比磨平的稿子值钱十倍。'" },
  { category: "工坊", text: "颜色比形状更先到达观众的脑子。" },
  { category: "工坊", text: "构图三秒法则：观众三秒内看到主体，否则失败。" },
  { category: "工坊", text: "做角色看剪影，做场景看光，做视频看运镜。" },

  // 彩蛋 (5)
  { category: "彩蛋", text: "据说 prompt 写得好的人，提示词工程不是工程，是诗。" },
  { category: "彩蛋", text: "仔细看，box-forge 的盒盖上藏着一颗四角星。" },
  { category: "彩蛋", text: "如果生成失败 3 次，可能是模型在罢工——换个角度问问看。" },
  { category: "彩蛋", text: "炉子很烫，建议戴手套。（温馨提示）" },
  { category: "彩蛋", text: "本工坊不接受 'make it pop' 这种 prompt。" },
];
