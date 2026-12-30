import type { AriaLabelConfig } from "@xyflow/react";

const DIRECTION_LABEL: Record<string, string> = { up: "上", down: "下", left: "左", right: "右" };
const NODE_HELP = "按回车或空格选中节点；按 Esc 取消选中。";

/** React Flow 自带的读屏说明默认是英文；这里换成中文，只说能做的事。 */
export const READONLY_ARIA_LABELS: Partial<AriaLabelConfig> = {
  "node.a11yDescription.default": NODE_HELP,
  "node.a11yDescription.keyboardDisabled": NODE_HELP,
  "node.a11yDescription.ariaLiveMessage": ({ direction }) => `节点已向${DIRECTION_LABEL[direction] ?? ""}移动`,
  "edge.a11yDescription.default": "连线表示内容从哪个节点流向哪个节点。",
  "controls.ariaLabel": "画布缩放",
  "controls.zoomIn.ariaLabel": "放大",
  "controls.zoomOut.ariaLabel": "缩小",
  "controls.fitView.ariaLabel": "看全图",
  "controls.interactive.ariaLabel": "锁定画布",
  "minimap.ariaLabel": "画布缩略图",
  "handle.ariaLabel": "连接点",
};

const EDITABLE_NODE_HELP = `${NODE_HELP}选中后按方向键挪动、按 Delete 删除，也可以直接拖动。`;

// React Flow 12 在键盘可用时读的是 keyboardDisabled 这一条（键名与含义相反），两条都换掉
export const EDITABLE_ARIA_LABELS: Partial<AriaLabelConfig> = {
  ...READONLY_ARIA_LABELS,
  "node.a11yDescription.default": EDITABLE_NODE_HELP,
  "node.a11yDescription.keyboardDisabled": EDITABLE_NODE_HELP,
};
