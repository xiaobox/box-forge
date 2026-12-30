/**
 * 侧栏行名字尾部的渐隐遮罩：操作按钮出现时（悬停 / 键盘聚焦到这一行 / 菜单开着），名字尾部在按钮下淡出。
 * 用遮罩而不是缩短文字区：按钮出现、消失时文字不重排、不跳动；遮罩只作用在文字本身，与行底色
 * （常态 / 悬停 / 当前画布 / 深浅主题）无关，不用逐一配色。平时名字用满整行宽度。
 * 渐隐从距行尾 4.5rem 开始、3rem 处全透明，正好让出置顶与更多两个按钮（2 × 28px + 间距 + 行内边距）。
 * 类名必须整串写出来（Tailwind 只生成源码里原样出现的类），不要拼接。
 */

/** 按钮由悬停或键盘聚焦带出时。 */
export const ROW_TITLE_FADE_ON_REVEAL =
  "group-hover/row:[mask-image:linear-gradient(to_right,black_calc(100%_-_4.5rem),transparent_calc(100%_-_3rem))] group-has-[:focus-visible]/row:[mask-image:linear-gradient(to_right,black_calc(100%_-_4.5rem),transparent_calc(100%_-_3rem))]";

/** 菜单开着时（鼠标已经移到菜单上）。 */
export const ROW_TITLE_FADE = "[mask-image:linear-gradient(to_right,black_calc(100%_-_4.5rem),transparent_calc(100%_-_3rem))]";
