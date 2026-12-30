import { createContext } from "react";

/** 模版预览需要缩小后仍能看见素材；编辑器默认保留低缩放时的性能降级。 */
export const KeepMediaAtLowZoomContext = createContext(false);
