import { createStore, type StoreApi } from "zustand/vanilla";
import { slotOpen } from "../lib/attachRules";
import type { AttachSlot } from "../lib/generateOps";
import { REF_SINGLE_KEYS } from "../lib/opBuilders";
import type { CanvasSnapshot } from "../types";

interface CanvasHintState {
  text: string;
  /** 屏幕坐标；为空时显示在画布顶部中间。 */
  at: { x: number; y: number } | null;
  /** 不自己消失，等调用方收起（拖线途中的说明）。 */
  sticky: boolean;
  key: number;
}

/** 拖线松手在空白处弹出的「新建并连线」菜单。screen 是屏幕坐标（菜单位置），flow 是画布坐标（新节点落点）。 */
export interface ConnectMenuState {
  sourceId: string;
  screen: { x: number; y: number };
  flow: { x: number; y: number };
}

export interface UploadState {
  fileName: string;
  /** 为空 = 正在上传。 */
  error: string | null;
}

/**
 * 完整预览（画布作品详情）开着的素材：siblings 是弹层里能左右翻的同一批结果（含它自己，按结果顺序）；
 * nodeId 是产出它的节点（详情里「在画布上修改」回到这里），不知道时没有。
 */
export interface AssetPreviewRequest {
  assetId: string;
  siblings: readonly string[];
  nodeId?: string;
}

/** 打开浮层时的附带要求（不给 = 鼠标点开：焦点不动，浮层按需平移让出节点）。 */
export interface OpenInspectorOptions {
  /** 用键盘打开（工具栏按钮用键盘按下、卡片上按回车、问题清单定位）：焦点交给浮层正文第一个可编辑项。 */
  focus?: boolean;
  /** 调用方已经把视角放好（定位到节点时居中并让出浮层的位置）：浮层打开时不再平移。 */
  placed?: boolean;
}

/** 最近一次打开浮层的附带要求：浮层挂上后照办并取走（settleInspectorRequest），每次打开换一个新编号。 */
export interface InspectorRequest {
  nodeId: string;
  seq: number;
  focus: boolean;
  placed: boolean;
}

interface SelectChange {
  id: string;
  selected: boolean;
}

/** 编辑页本地界面状态：选中、指针旁提示、连线菜单、浮层开合、上传进度。不进文档、不进撤销栈。 */
export interface CanvasUiState {
  selectedNodeIds: ReadonlySet<string>;
  selectedEdgeIds: ReadonlySet<string>;
  hint: CanvasHintState | null;
  /**
   * 浮层开给哪个节点：只有明确的打开动作（点一下卡片、聚焦卡片按回车、新建、定位）才记下，
   * 拖动、框选、多选这些只改变选中的操作不打开（2026-10-05 修订）。它不再是唯一选中的节点时随之清掉。
   */
  inspectorFor: string | null;
  /** 这次打开浮层的附带要求（焦点进不进浮层、视角是否已放好）；浮层照办后清掉。 */
  inspectorRequest: InspectorRequest | null;
  settleInspectorRequest: (seq: number) => void;
  /** 卡片上的 Dropdown 下拉正开着（节点 id）：开着期间不显示浮层，两层弹层不同时出现。 */
  cardMenuFor: string | null;
  /**
   * 正在上传 / 上传失败的记录：上传节点按节点 id，生成节点附件按 attachUploadKey。只在本页签，刷新后丢失
   * （文件本就要重新选）。
   */
  uploads: Readonly<Record<string, UploadState>>;
  /** 上传失败了几次（只增不减）：离开提示开着时又有文件没传上，据此不自动离开。 */
  uploadFailures: number;
  /** 拖线松手在空白处：在指针处弹「新建并连线」菜单。 */
  connectMenu: ConnectMenuState | null;
  /**
   * 请画布把视角适应到全部节点的次数（只增不减）：应用模版成功后发起页签请求一次，FlowCanvas 等节点量好尺寸再适应
   * （其他页签经推送收到内容时不请求，不抢别人的视角）。
   */
  fitRequest: number;
  /** 这次适应要等的文档序号（应用那一笔落库的 seq）：手上的 seq 还没到就是内容还没进来，先不适应。 */
  fitSeq: number;
  requestFit: (seq: number) => void;
  /** 初始视角已经放好（FlowCanvas onInit 之后）：?node= 定位要等它，免得被初始视角盖掉。 */
  viewportReady: boolean;
  setViewportReady: (ready: boolean) => void;
  /** 正在拖框选（起框到松手）：这期间不选连线、读屏不跟着数字连续播报。 */
  boxSelecting: boolean;
  setBoxSelecting: (on: boolean) => void;
  /** React Flow 报来的选中变化（点击、拖动、框选、多选）：只改选中，不打开浮层。 */
  applySelectChanges: (kind: "node" | "edge", changes: readonly SelectChange[]) => void;
  /** 只选中这个节点并打开它的浮层：新建、定位（深链、问题清单、跳转）这些明确动作用。 */
  selectAndOpen: (nodeId: string, opts?: OpenInspectorOptions) => void;
  clearSelection: () => void;
  /**
   * 文档里已经没有的节点 / 连线（别处删了、撤销了「添加」、整份重读）从选中里拿掉；
   * 连线菜单的起点不在了也一并关掉（否则再撤销回来菜单会在旧位置重新弹出）。
   */
  pruneSelection: (snapshot: CanvasSnapshot) => void;
  showHint: (text: string, at?: { x: number; y: number } | null, opts?: { sticky?: boolean }) => void;
  clearHint: () => void;
  /** 关掉这个节点的浮层（点「关闭」）：节点仍选中。 */
  dismissInspector: (nodeId: string) => void;
  /**
   * 点了一下这张卡片（不是卡片里的控件）、或聚焦卡片按了回车：它是唯一选中的节点时打开浮层。
   * 带 focus 时浮层已经开着也把焦点交进去（卡片上再按一次回车）。
   */
  openInspector: (nodeId: string, opts?: OpenInspectorOptions) => void;
  setCardMenu: (nodeId: string, open: boolean) => void;
  setUpload: (key: string, state: UploadState) => void;
  clearUpload: (key: string) => void;
  openConnectMenu: (menu: ConnectMenuState) => void;
  closeConnectMenu: () => void;
  /**
   * 完整预览开着的素材（卡片上的「放大预览」、双击结果区、点浮层里的缩略图）：画布自己的作品详情，
   * 视频有声音与进度条、文本全文。开着时画布不接管空格（弹层里空格是播放 / 暂停）。
   */
  assetPreview: AssetPreviewRequest | null;
  /** 打开完整预览；不传同批结果时只有它自己，nodeId 是产出它的节点。不改选中、不开关浮层。 */
  openAssetPreview: (assetId: string, siblings?: readonly string[], nodeId?: string) => void;
  closeAssetPreview: () => void;
}

const EMPTY: ReadonlySet<string> = new Set();

/** 生成节点附件的上传记录键「节点 id:位置」：与上传节点共用 uploads 表，离开提示与失败计数一并算上。 */
export function attachUploadKey(nodeId: string, slot: string): string {
  return `${nodeId}:${slot}`;
}

/**
 * 新建节点，并把焦点交进它的浮层（新建即编辑，A-5）：比对新建前后浮层开给了谁，开给了一个新节点才交。
 * 上传、从作品中选要先选素材，这一刻还没建，不算。工具栏（键盘按下时）与空白引导的「添加节点」共用。
 */
export function addAndFocusInspector(ui: StoreApi<CanvasUiState>, add: () => void): void {
  const before = ui.getState().inspectorFor;
  add();
  const opened = ui.getState().inspectorFor;
  if (opened !== null && opened !== before) ui.getState().openInspector(opened, { focus: true });
}

/** 上传记录属于哪个节点（节点 id 里没有冒号）。 */
function uploadOwner(key: string): string {
  return key.split(":")[0];
}

/**
 * 这条上传记录还留不留：节点不在了不留；生成节点附件的失败原因，在那个位置已经被填上（连了一张图进首帧）、
 * 或换了模式不再有这个位置时不留（否则没有「添加」可点却一直说「请重试」，换回来旧原因又冒出来）。
 * 正在上传的不动（传完时会再查一遍位置），图片列表的失败原因也不动（还能再加）。
 */
function keepUpload(key: string, upload: UploadState, snapshot: CanvasSnapshot): boolean {
  const node = snapshot.nodes[uploadOwner(key)];
  if (!node) return false;
  const slot = key.split(":")[1] as AttachSlot | undefined;
  if (slot === undefined || upload.error === null) return true;
  if (!slotOpen(node, slot)) return false;
  // 单个位置（首帧 / 尾帧 / 参考视频 / 要修改的视频）有了素材就不再需要这句
  const value = (node.data as unknown as Record<string, unknown>)[slot];
  return !((REF_SINGLE_KEYS as readonly string[]).includes(slot) && value !== null && value !== undefined);
}

function onlySelected(selected: ReadonlySet<string>, nodeId: string): boolean {
  return selected.size === 1 && selected.has(nodeId);
}

function keepPresent(current: ReadonlySet<string>, present: Record<string, unknown>): ReadonlySet<string> {
  return [...current].every((id) => id in present) ? current : new Set([...current].filter((id) => id in present));
}

function merge(current: ReadonlySet<string>, changes: readonly SelectChange[]): ReadonlySet<string> {
  const next = new Set(current);
  for (const change of changes) {
    if (change.selected) next.add(change.id);
    else next.delete(change.id);
  }
  const same = next.size === current.size && [...next].every((id) => current.has(id));
  return same ? current : next;
}

export function createCanvasUiStore(): StoreApi<CanvasUiState> {
  let hintKey = 0;
  let requestSeq = 0;
  const request = (nodeId: string, opts: OpenInspectorOptions = {}): InspectorRequest => {
    requestSeq += 1;
    return { nodeId, seq: requestSeq, focus: !!opts.focus, placed: !!opts.placed };
  };
  return createStore<CanvasUiState>()((set, get) => ({
    selectedNodeIds: EMPTY,
    selectedEdgeIds: EMPTY,
    hint: null,
    inspectorFor: null,
    inspectorRequest: null,
    settleInspectorRequest(seq) {
      if (get().inspectorRequest?.seq === seq) set({ inspectorRequest: null });
    },
    cardMenuFor: null,
    uploads: {},
    uploadFailures: 0,
    connectMenu: null,
    assetPreview: null,
    fitRequest: 0,
    fitSeq: 0,
    requestFit(seq) {
      set({ fitRequest: get().fitRequest + 1, fitSeq: seq });
    },
    viewportReady: false,
    setViewportReady(ready) {
      if (get().viewportReady !== ready) set({ viewportReady: ready });
    },
    boxSelecting: false,
    setBoxSelecting(on) {
      if (get().boxSelecting !== on) set({ boxSelecting: on });
    },
    applySelectChanges(kind, changes) {
      if (kind === "node") {
        const next = merge(get().selectedNodeIds, changes);
        if (next === get().selectedNodeIds) return;
        // 拖动开着浮层的那个节点：选中不变，浮层跟着它；换选别的、多选、取消选中：浮层关掉，新选中的也不弹
        const open = get().inspectorFor;
        const keep = open !== null && onlySelected(next, open);
        set({
          selectedNodeIds: next,
          inspectorFor: keep ? open : null,
          inspectorRequest: keep ? get().inspectorRequest : null,
        });
      } else {
        const next = merge(get().selectedEdgeIds, changes);
        if (next !== get().selectedEdgeIds) set({ selectedEdgeIds: next });
      }
    },
    selectAndOpen(nodeId, opts) {
      set({
        selectedNodeIds: new Set([nodeId]),
        selectedEdgeIds: EMPTY,
        inspectorFor: nodeId,
        inspectorRequest: request(nodeId, opts),
      });
    },
    clearSelection() {
      set({ selectedNodeIds: EMPTY, selectedEdgeIds: EMPTY, inspectorFor: null, inspectorRequest: null });
    },
    pruneSelection(snapshot) {
      const { selectedNodeIds, selectedEdgeIds, inspectorFor, cardMenuFor, connectMenu, uploads } = get();
      const nodes = keepPresent(selectedNodeIds, snapshot.nodes);
      const edges = keepPresent(selectedEdgeIds, snapshot.edges);
      const open = inspectorFor && inspectorFor in snapshot.nodes ? inspectorFor : null;
      // 下拉开着时节点被别处删了：下拉随卡片卸下、不会再报「关了」，记号在这里清掉，免得浮层一直让着它
      const cardMenu = cardMenuFor && cardMenuFor in snapshot.nodes ? cardMenuFor : null;
      const menu = connectMenu && connectMenu.sourceId in snapshot.nodes ? connectMenu : null;
      // 节点不在了（删了、撤销了「添加」）：它的上传记录一并清掉，再撤销回来不会带着旧的失败原因；附件位置的过时失败原因同理
      const keptUploads = Object.entries(uploads).every(([key, upload]) => keepUpload(key, upload, snapshot))
        ? uploads
        : Object.fromEntries(Object.entries(uploads).filter(([key, upload]) => keepUpload(key, upload, snapshot)));
      if (
        nodes === selectedNodeIds &&
        edges === selectedEdgeIds &&
        open === inspectorFor &&
        cardMenu === cardMenuFor &&
        menu === connectMenu &&
        keptUploads === uploads
      ) {
        return;
      }
      set({
        selectedNodeIds: nodes,
        selectedEdgeIds: edges,
        inspectorFor: open,
        cardMenuFor: cardMenu,
        connectMenu: menu,
        uploads: keptUploads,
      });
    },
    showHint(text, at = null, opts = {}) {
      hintKey += 1;
      set({ hint: { text, at, sticky: opts.sticky ?? false, key: hintKey } });
    },
    clearHint() {
      set({ hint: null });
    },
    dismissInspector(nodeId) {
      if (get().inspectorFor === nodeId) set({ inspectorFor: null, inspectorRequest: null });
    },
    openInspector(nodeId, opts = {}) {
      if (!onlySelected(get().selectedNodeIds, nodeId)) return;
      if (get().inspectorFor !== nodeId) {
        set({ inspectorFor: nodeId, inspectorRequest: request(nodeId, opts) });
        return;
      }
      // 已经开着：只把焦点交进去；还没挂上的那次打开的「视角已放好」保留
      if (opts.focus) {
        const pending = get().inspectorRequest;
        set({ inspectorRequest: request(nodeId, { focus: true, placed: pending?.nodeId === nodeId && pending.placed }) });
      }
    },
    setCardMenu(nodeId, open) {
      const next = open ? nodeId : get().cardMenuFor === nodeId ? null : get().cardMenuFor;
      if (next !== get().cardMenuFor) set({ cardMenuFor: next });
    },
    setUpload(key, state) {
      const failed = state.error !== null && get().uploads[key]?.error !== state.error;
      set({
        uploads: { ...get().uploads, [key]: state },
        uploadFailures: get().uploadFailures + (failed ? 1 : 0),
      });
    },
    clearUpload(key) {
      if (!(key in get().uploads)) return;
      const next = { ...get().uploads };
      delete next[key];
      set({ uploads: next });
    },
    openConnectMenu(menu) {
      set({ connectMenu: menu, hint: null });
    },
    closeConnectMenu() {
      if (get().connectMenu) set({ connectMenu: null });
    },
    openAssetPreview(assetId, siblings, nodeId) {
      const list = siblings && siblings.includes(assetId) ? siblings : [assetId];
      set({ assetPreview: nodeId ? { assetId, siblings: list, nodeId } : { assetId, siblings: list } });
    },
    closeAssetPreview() {
      if (get().assetPreview) set({ assetPreview: null });
    },
  }));
}
