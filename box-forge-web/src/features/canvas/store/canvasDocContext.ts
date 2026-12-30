import { createContext } from "react";
import type { StoreApi } from "zustand";
import type { CanvasDocState } from "./canvasDocStore";

export const CanvasDocContext = createContext<StoreApi<CanvasDocState> | null>(null);
