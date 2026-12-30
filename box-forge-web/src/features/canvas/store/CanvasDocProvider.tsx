import { useEffect, useRef, useState, type ReactNode } from "react";
import type { StoreApi } from "zustand";
import { subscribeResumableStream } from "../../../shared/sse/resumableEventStream";
import { getCanvas, postCanvasOps } from "../api";
import { isCanvasUnavailableStatus } from "../lib/canvasUnavailable";
import { affectsPreview, affectsRunState } from "../lib/docChange";
import type { CanvasDoc } from "../types";
import { CanvasDocContext } from "./canvasDocContext";
import { createCanvasDocStore, type CanvasDocDeps, type CanvasDocState } from "./canvasDocStore";
import { createRunInputsVersion, RunInputsVersionContext } from "./runInputsVersion";

interface Props {
  /** 还没读到画布时为空：子树照常挂着，读画布的地方先显示占位。 */
  doc: CanvasDoc | undefined;
  children: ReactNode;
  /** 页面在这里传 onGone（画布已不存在时回调一次）；测试替身也走这里，默认走真接口。只在建 store 时读一次。 */
  deps?: Partial<CanvasDocDeps>;
  /**
   * 画布推送上的运行事件与就绪帧，以及已确认的画布改到了影响生成结果的内容（写入被确认、别处的写入到达）：编辑页传状态缓存的处理器
   * （hooks/useCanvasState.createRunEventHandlers）。
   */
  runEvents?: {
    onTransient: (type: string, payload: Record<string, unknown>) => void;
    onReady: () => void;
    onDocConfirmed?: () => void;
  };
}

interface Holder {
  canvasId: string;
  store: StoreApi<CanvasDocState>;
}

/**
 * 一张画布一个 store：读到画布才建；换了一张画布（id 变了）就整份重建，旧 store 的事件流随之关掉。
 * 子树始终挂在同一个位置——画布读到那一刻不重挂，右栏已经勾上的核对项、写到一半的说明都还在。
 * 换画布时也只换 store、不重挂子树：子组件自己的界面状态（选中哪张卡片、画布视角等）会留着，
 * 要随画布清空的由调用方按画布挂 key（编辑页按画布整页重挂，一页里画布不会换）。
 * 画布事件流也归它：从手上的 seq 续上，自己写入的回声、别人的写入都经 store.receive 落地。
 * 页面重读到更新的画布经 adopt 换进来。
 * 同一条推送上还有不带序号的运行事件（run / node_run）与每条连接的就绪帧，原样转给 runEvents
 * （按最新一次渲染传进来的那组转，换处理器不重连事件流）。
 * 已确认的画布版本（seq）变了（前进，或整份重读退回到服务端更旧的版本）时：内容或节点名变了给预检依据加一；改到影响
 * 生成结果的内容时告诉 runEvents.onDocConfirmed 重读运行状态（「需要重新生成」是服务端按文档算的）。挪位置、改尺寸
 * 都不算（第 3 批 C22）。
 * 事件流的两种控制帧：「已删除」（或连接时 404 / 403）交给 store.notifyGone，与写入 / 重读回 404
 * 同一条通道，页面经 deps.onGone 只收到一次通知；「积压太多要重读」交给 store.reload 整份
 * 重读，读完若还挂着、画布也还在，就按新的 seq 重新订阅。
 */
export function CanvasDocProvider({ doc, children, deps, runEvents }: Props) {
  const [holder, setHolder] = useState<Holder | null>(null);
  const [inputs] = useState(createRunInputsVersion);
  const runEventsRef = useRef(runEvents);
  useEffect(() => {
    runEventsRef.current = runEvents;
  });
  if (doc && holder?.canvasId !== doc.id) {
    setHolder({
      canvasId: doc.id,
      store: createCanvasDocStore(doc, { postOps: postCanvasOps, fetchDoc: () => getCanvas(doc.id), ...deps }),
    });
  }
  const store = doc && holder?.canvasId === doc.id ? holder.store : null;

  useEffect(() => {
    if (store && doc) store.getState().adopt(doc);
  }, [doc, store]);

  useEffect(() => {
    if (!store) return;
    return store.subscribe((state, previous) => {
      if (state.seq === previous.seq) return;
      // 预检依据：内容或节点名变了就加一；运行状态：只有影响指纹的内容变了才重读（C22 / 审查 S-8）
      const runStateChanged = affectsRunState(previous.confirmed, state.confirmed);
      if (affectsPreview(previous.confirmed, state.confirmed, runStateChanged)) inputs.bump();
      if (runStateChanged) runEventsRef.current?.onDocConfirmed?.();
    });
  }, [store, inputs]);

  useEffect(() => {
    if (!store) return;
    const controller = new AbortController();
    const subscribe = () => {
      const { canvasId, seq } = store.getState();
      void subscribeResumableStream({
        url: `/api/v1/sse/canvases/${canvasId}/events`,
        signal: controller.signal,
        lastEventId: seq,
        isGoneStatus: isCanvasUnavailableStatus,
        onEvent: (event) => store.getState().receive(event),
        onGone: () => store.getState().notifyGone(),
        onTransient: (type, payload) => runEventsRef.current?.onTransient(type, payload),
        onReady: () => runEventsRef.current?.onReady(),
        onReload: () => {
          if (controller.signal.aborted) return;
          void store
            .getState()
            .reload()
            .then(() => {
              if (controller.signal.aborted || store.getState().gone) return;
              subscribe();
            });
        },
      });
    };
    subscribe();
    return () => controller.abort();
  }, [store]);

  return (
    <CanvasDocContext.Provider value={store}>
      <RunInputsVersionContext.Provider value={inputs}>{children}</RunInputsVersionContext.Provider>
    </CanvasDocContext.Provider>
  );
}
