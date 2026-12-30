/**
 * 只读文本框聚焦时的中性描边。共享输入框聚焦是 ember 描边 + 光环（「可以编辑」的信号）；只读框能聚焦（选中、复制、
 * 键盘滚动），焦点要看得见，但换成中性色。取 fg-muted 一档：深浅两套与框底的对比都在 3:1 以上（fg-subtle 在深色下
 * 只有约 2.6:1）。用 read-only 变体：选择器比共享的 focus 样式多一级，不靠样式表里的先后。
 */
export const READONLY_FOCUS_CLASS = "read-only:focus:border-fg-muted read-only:focus:ring-fg-muted/25";
