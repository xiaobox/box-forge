/** 首次成功庆祝（接口约定 iridescent 预算的第 3 处）的一次性闸门。
 *  key 风格对齐现有 `box-forge-*` localStorage 约定（如 box-forge-library-view）。 */
export const FIRST_SUCCESS_CELEBRATION_KEY = "box-forge-first-success-celebrated";

/** 检查并占用「首次成功庆祝」名额：全站第一次调用返回 true 并立即落标记，
 *  之后永远 false。localStorage 不可用（隐私模式等）时静默放弃庆祝，不抛错。 */
export function claimFirstSuccessCelebration(): boolean {
  try {
    if (window.localStorage.getItem(FIRST_SUCCESS_CELEBRATION_KEY) !== null) {
      return false;
    }
    window.localStorage.setItem(
      FIRST_SUCCESS_CELEBRATION_KEY,
      new Date().toISOString(),
    );
    return true;
  } catch {
    return false;
  }
}
