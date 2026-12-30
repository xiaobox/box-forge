export interface TagOption {
  tag: string;
  count: number;
}

/**
 * 筛选面板单栏 chip 的展示顺序：按 count 降序 → count 为 0 的殿后；同 count 保持词表原顺序
 * （稳定排序）。不做「已选置顶」——选中后把词挪到最前会让整栏在用户点击的瞬间跳位
 * （2026-09-03 用户实测反馈）；选中态靠高亮表达，位置不动。不修改传入数组。
 */
export function orderTagOptions(options: readonly TagOption[]): TagOption[] {
  return [...options].sort((a, b) => {
    const aZero = a.count === 0 ? 1 : 0;
    const bZero = b.count === 0 ? 1 : 0;
    if (aZero !== bZero) return aZero - bZero;
    return b.count - a.count;
  });
}
