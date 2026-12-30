/** 后端 user channel SSE event 的原始 payload（snake_case）。 */
export type NotificationKind = "image" | "video" | "digital_human" | "audio" | "text";

export type RawNotificationPayload = {
  generation_id: string;
  owner_user_id: string;
  kind: NotificationKind;
  model_id: string;
  status: "succeeded" | "failed";
  asset_ids: string[];
  first_thumbnail_key: string | null;
  error_code: string | null;
  error_message: string | null;
  completed_at: string;
  canvas_node_run_id?: string | null;
};

/** SSE event 包装（completed / failed 变体）。 */
export type RawCompletedEvent = {
  type: "generation_completed" | "generation_failed";
  payload: RawNotificationPayload;
};

/** SSE event 包装（asset 删除变体）。
 * `generation_id` 在 asset 来自某次生成时携带，便于前端就地把这张 asset
 * 从对应 generation 卡片里去掉；上传产生的 asset 没有 generation_id。 */
export type RawAssetDeletedEvent = {
  type: "asset_deleted";
  payload: { asset_id: string; generation_id: string | null };
};

export type RawNotificationEvent = RawCompletedEvent | RawAssetDeletedEvent;

/** Store 内的通知（camelCase + read 标记 + 本地 createdAt）。 */
export type Notification = {
  id: string; // = generation_id（去重 key）
  generationId: string;
  kind: NotificationKind;
  modelId: string;
  status: "succeeded" | "failed";
  assetIds: string[];
  firstThumbnailKey: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  completedAt: string;
  read: boolean;
  createdAt: number;
  /** 来自画布的生成：失败时「查看任务」跳画布。可选：测试里手写的通知对象与本地存着的旧通知都没有它。 */
  canvasNodeRunId?: string | null;
};

export function fromRawEvent(event: RawCompletedEvent): Omit<Notification, "read" | "createdAt"> {
  const p = event.payload;
  return {
    id: p.generation_id,
    generationId: p.generation_id,
    kind: p.kind,
    modelId: p.model_id,
    status: p.status,
    assetIds: p.asset_ids,
    firstThumbnailKey: p.first_thumbnail_key,
    errorCode: p.error_code,
    errorMessage: p.error_message,
    completedAt: p.completed_at,
    canvasNodeRunId: p.canvas_node_run_id ?? null,
  };
}
