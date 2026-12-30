/**
 * Radix `PopoverContentNonModal.onInteractOutside` 只对 `Popover.Trigger`
 * 做「不算 outside」豁免（`context.triggerRef.current?.contains(target)`）；
 * `FilterPanel` 锚定的是 `Popover.Anchor virtualRef`——压根没有渲染 `Trigger`，
 * `triggerRef.current` 恒为 null，豁免形同虚设。用户点 SearchBar 里的「筛选」
 * 按钮想关闭面板时：`pointerdown` 先被判定为 outside 触发 `onOpenChange(false)`，
 * 紧接着 `click` 冒泡到按钮又调用 `onOpenFilters()` 重新打开——面板"闪一下关不掉"。
 * `FilterPanel` 用这个纯函数手写同款豁免：判定目标落在 `anchorRef`（整条
 * SearchBar 容器，包含「筛选」按钮）内就不算 outside，交回给按钮自己的
 * onClick toggle 处理。（拆到独立文件是为了满足 `react-refresh/only-export-components`
 * ——`FilterPanel.tsx` 只导出组件与类型。）
 */
export function shouldIgnoreOutsideInteraction(
  target: Node | null,
  anchorEl: HTMLElement | null,
): boolean {
  return Boolean(target && anchorEl?.contains(target));
}
