import type { ModelInfo } from "../../../lib/types";
import { ProviderChip, getProviderMeta } from "./ProviderIcon";

/**
 * Model 选定后展示 provider chip + label + model_id + description 的小卡片。
 * t2i / t2v 共用一份，DOM/样式整齐统一。
 */
export function ModelInfoCard({ model }: { model: ModelInfo }) {
  return (
    <div className="mt-3 flex items-start gap-3 rounded-md border border-border/60 bg-surface-2/40 px-3.5 py-3">
      <ProviderChip modelId={model.model_id} size={14} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-fg">
            {getProviderMeta(model.model_id).label}
          </span>
          <span className="text-fg-subtle/50">·</span>
          {/* text-[10px] 合法 escape：model_id mono 字符串太长，标准 text-xs 也放不下 */}
          <span className="truncate font-mono text-[10px] text-fg-subtle">
            {model.model_id}
          </span>
        </div>
        {model.description && (
          <p className="mt-1 text-xs leading-relaxed text-fg-muted">
            {model.description}
          </p>
        )}
      </div>
    </div>
  );
}
