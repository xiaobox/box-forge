import type { CanvasOp, CanvasPath, CanvasSnapshot } from "../types";

/**
 * 前端的路径级 op 应用器（D-8）：与后端 app/canvas/ops.py `_apply_one` 同语义，
 * 不可变更新、只复制被改到的那一条路径（其余节点对象原样复用，画布不必全量重建）。
 * 应用时顺手记下每条 op 的逆操作，撤销 = 把逆操作作为新的一次写入提交。
 * 结构不变量（节点形状、父子关系）只由后端守；这里只管「这条 op 在本地落不落得下」。
 *
 * op 的 `value` / `if_match`，以及每条落下的 op 生成的逆操作里的 `value`，全部按引用
 * 采用（不深拷贝）——调用方把这些对象交出去之后不能再改动它们，否则会连带改了快照里
 * 已经落地的值，或者改了之前某条逆操作里存的旧值。
 */
export interface AppliedOps {
  snapshot: CanvasSnapshot;
  /** 每条 op 本地有没有落下：路径不在、已存在、if_match 对不上的不落。 */
  applied: boolean[];
  /**
   * 每条 op 的逆操作；为 null 当且仅当对应的 op 没有落下（`applied[i] === false`）——
   * 已经落下的 op 一定有一个可重放的逆操作。列表项的删除是特例：逆操作不是把这一项
   * `add` 插回去，而是把整条列表 `set` 回删除前的样子（删除会让后面的元素整体前移
   * 一格，单条插回没法表达「后面的元素也要退回原位」，会让撤销落到错位之后的邻居上）。
   */
  inverse: Array<CanvasOp | null>;
}

const MISSING = Symbol("missing");
type Container = Record<string, unknown> | unknown[];

function isContainer(value: unknown): value is Container {
  return typeof value === "object" && value !== null;
}

function child(container: Container, key: string | number): unknown {
  if (Array.isArray(container)) {
    // 对齐后端 `isinstance(key, int)`：1.5 这种非整数下标一律当不存在，不能落到
    // container[1.5] 上——JS 数组对非整数数字下标返回 undefined（不是 MISSING），
    // 会被误判成「现值是 undefined」而不是「这一格根本不存在」。
    return typeof key === "number" && Number.isInteger(key) && key >= 0 && key < container.length
      ? container[key]
      : MISSING;
  }
  return typeof key === "string" && Object.prototype.hasOwnProperty.call(container, key)
    ? container[key]
    : MISSING;
}

function getAt(root: unknown, path: CanvasPath): unknown {
  let cur: unknown = root;
  for (const key of path) {
    if (!isContainer(cur)) return MISSING;
    cur = child(cur, key);
    if (cur === MISSING) return MISSING;
  }
  return cur;
}

/**
 * 画布里的值都是 JSON：按 JSON 语义比较（键顺序无关）。
 * 已知边界，故意不特殊处理：Python 的 `==` 把 `bool` 当 `int` 的子类比较，后端
 * `current != op["if_match"]` 因此会认为 `True == 1`；这里严格按 JSON 类型区分
 * 布尔与数字，`jsonEqual(true, 1)` 恒为 false。画布字段类型固定（同一个字段不会
 * 一会儿是布尔一会儿是数字），实际数据里不会撞上这条跨语言分歧。
 */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!isContainer(a) || !isContainer(b)) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => jsonEqual(item, b[i]));
  }
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  return (
    ak.length === bk.length &&
    ak.every((k) => Object.prototype.hasOwnProperty.call(bo, k) && jsonEqual(ao[k], bo[k]))
  );
}

/** 沿 path 逐层浅复制，把 path 指向的容器换成 update 的结果。 */
function replaceAt(root: Container, path: CanvasPath, update: (target: Container) => Container): Container {
  if (path.length === 0) return update(root);
  const [key, ...rest] = path;
  const next = child(root, key) as Container;
  const replaced = replaceAt(next, rest, update);
  if (Array.isArray(root)) {
    const copy = root.slice();
    copy[key as number] = replaced;
    return copy;
  }
  return { ...root, [key as string]: replaced };
}

function applyOne(snapshot: Container, op: CanvasOp): { snapshot: Container; inverse: CanvasOp | null } | null {
  const { path } = op;
  if (path.length < 2) return null;
  const parentPath = path.slice(0, -1);
  const key = path[path.length - 1];
  const parent = getAt(snapshot, parentPath);
  if (!isContainer(parent)) return null;
  const current = child(parent, key);
  // 用 !== undefined 而不是 "if_match" in op：JSON 序列化会把值为 undefined 的键整个
  // 丢掉，后端从来收不到这个键，视为没给 if_match；显式传 undefined 应该按同样的方式
  // 处理（否则调用方随手 spread 出一个 if_match: undefined 会被误判成「要求现值等于
  // undefined」，现值不可能是 undefined，于是任何 op 都会被拒）。
  if (op.if_match !== undefined && (current === MISSING || !jsonEqual(current, op.if_match))) return null;

  if (op.op === "add") {
    if (Array.isArray(parent) || typeof key !== "string" || current !== MISSING) return null;
    const value = op.value;
    return {
      snapshot: replaceAt(snapshot, parentPath, (p) => ({ ...(p as Record<string, unknown>), [key]: value })),
      inverse: { op: "del", path },
    };
  }

  if (op.op === "set") {
    const whole = path.length === 2;
    if (current === MISSING) {
      const creatable = !Array.isArray(parent) && typeof key === "string" && path.length > 2;
      if (whole || !creatable) return null;
    }
    const value = op.value;
    const nextSnapshot = replaceAt(snapshot, parentPath, (p) => {
      if (Array.isArray(p)) {
        const copy = p.slice();
        copy[key as number] = value;
        return copy;
      }
      return { ...p, [key as string]: value };
    });
    return {
      snapshot: nextSnapshot,
      inverse: current === MISSING ? { op: "del", path } : { op: "set", path, value: current },
    };
  }

  if (op.op === "del") {
    if (current === MISSING) return null;
    if (Array.isArray(parent)) {
      // 逆操作是把整条列表 set 回删除前的样子（`parent` 此刻就是删除前的那份，
      // 还没被下面的 replaceAt 换掉）——不能对称地写「add 插回这一项」：删除会让
      // 后面的元素整体前移一格，单条插回没法表达「后面的元素也要退回原位」。
      return {
        snapshot: replaceAt(snapshot, parentPath, (p) => (p as unknown[]).filter((_, i) => i !== key)),
        inverse: { op: "set", path: parentPath, value: parent },
      };
    }
    return {
      snapshot: replaceAt(snapshot, parentPath, (p) => {
        const copy = { ...(p as Record<string, unknown>) };
        delete copy[key as string];
        return copy;
      }),
      inverse: { op: "add", path, value: current },
    };
  }
  return null;
}

/**
 * 依次应用；落不下的跳过（与后端一致：一条被拒不影响其余）。输入的快照不会被改动；
 * op 的 `value`/`if_match` 按引用采用，调用方交出去之后不要再改动那个对象。
 */
export function applyCanvasOps(snapshot: CanvasSnapshot, ops: readonly CanvasOp[]): AppliedOps {
  let working = snapshot as unknown as Container;
  const applied: boolean[] = [];
  const inverse: Array<CanvasOp | null> = [];
  for (const op of ops) {
    const result = applyOne(working, op);
    if (result === null) {
      applied.push(false);
      inverse.push(null);
      continue;
    }
    working = result.snapshot;
    applied.push(true);
    inverse.push(result.inverse);
  }
  return { snapshot: working as unknown as CanvasSnapshot, applied, inverse };
}

/** 画布里某一处现在的值；不存在为 undefined。 */
export function valueAt(snapshot: CanvasSnapshot, path: CanvasPath): unknown {
  const value = getAt(snapshot, path);
  return value === MISSING ? undefined : value;
}
