import { createContext } from "react";
import type { FeatureAccessRow } from "../feature-access/types";

export interface FeatureAccessOperationResult {
  row: FeatureAccessRow;
  refreshError: unknown;
  refresh: () => Promise<void>;
}
export type StartFeatureAccessOperation = (row: FeatureAccessRow, enabled: boolean) => {
  complete: (result: FeatureAccessOperationResult) => void;
  fail: (error: unknown) => void;
};
export interface TrackedFeatureAccessOperation {
  result?: FeatureAccessOperationResult;
  expired?: boolean;
  refreshing?: boolean;
}
export interface FeatureAccessOperations {
  start: StartFeatureAccessOperation;
  get: (row: FeatureAccessRow) => TrackedFeatureAccessOperation | undefined;
  retryRefresh: (row: FeatureAccessRow) => Promise<void>;
}
export const FeatureAccessOperationContext = createContext<FeatureAccessOperations | null>(null);
