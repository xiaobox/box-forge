export interface GridCell {
  col: number;
  row: number;
}

/**
 * 分列菜单里的方向键：上下在本列里走（到头绕回本列另一端），左右换列并停在同一行
 * （那一列没这么多行就停在最后一项，到头绕回另一侧的列）。columns 是每列的项数。其他键返回 null。
 */
export function gridMove(columns: readonly number[], at: GridCell, key: string): GridCell | null {
  const size = (col: number) => columns[col] ?? 0;
  if (key === "ArrowDown" || key === "ArrowUp") {
    const step = key === "ArrowDown" ? 1 : -1;
    return { col: at.col, row: (at.row + step + size(at.col)) % size(at.col) };
  }
  if (key === "ArrowRight" || key === "ArrowLeft") {
    const step = key === "ArrowRight" ? 1 : -1;
    const col = (at.col + step + columns.length) % columns.length;
    return { col, row: Math.min(at.row, size(col) - 1) };
  }
  return null;
}
