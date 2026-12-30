/**
 * 用键盘删除后把焦点交给顶栏「撤销」（多选操作条、节点浮层的删除共用）。
 * 刷新后再挪：按钮随选中清空收起、「撤销」此时还没从置灰里恢复，等这一轮渲染完。
 */
export function focusUndoLater(): void {
  window.setTimeout(() => document.querySelector<HTMLElement>("[data-canvas-undo]")?.focus(), 0);
}
