import { getProviderMeta } from "../../../../shared/components/forge/ProviderIcon";
import type { ModelCapability } from "../../../../lib/types";
import type { PolicyState } from "../policyReducer";
import { isModelAvailable } from "../policyReducer";
import { modelUnavailableReason } from "../disabledReason";
import { ModelRow } from "./ModelRow";
import { PolicyToggle } from "./PolicyToggle";

export interface VendorModel {
  model_id: string;
  display_name: string;
}

interface Props {
  capability: ModelCapability;
  vendor: string;
  models: VendorModel[];
  state: PolicyState;
  typeOff: boolean;
  onToggleVendor: () => void;
  onToggleModel: (modelId: string) => void;
}

export function VendorGroup({
  capability,
  vendor,
  models,
  state,
  typeOff,
  onToggleVendor,
  onToggleModel,
}: Props) {
  const meta = getProviderMeta(models[0]?.model_id ?? vendor);
  const availableCount = models.filter((m) => isModelAvailable(capability, m.model_id, state)).length;
  // 厂商「有效开启」= 类型未关 且 该厂商还有未禁用模型。
  const vendorOn = !typeOff && availableCount > 0;
  // 部分启用（开了一部分但非全部）→ 开关半填，避免「开一个 = 整组全开」的误读。
  const vendorPartial = vendorOn && availableCount < models.length;
  const vendorAllOff = models.every((m) => state.disabled_model_ids.includes(m.model_id));

  return (
    <div className="rounded-xl border border-border bg-surface-2/30">
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <span
          aria-hidden
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
          style={{ backgroundColor: `${meta.color}1A`, color: meta.color }}
        >
          <svg width={14} height={14} viewBox="0 0 24 24" fill="currentColor">
            <path d={meta.path} />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-fg">{meta.label}</div>
          <div className="text-2xs text-fg-subtle">
            可用模型 {availableCount}/{models.length}
          </div>
        </div>
        <PolicyToggle
          on={vendorOn}
          indeterminate={vendorPartial}
          onToggle={onToggleVendor}
          label={`${meta.label} 整组`}
          size="md"
        />
      </div>
      <div className="border-t border-border/60 px-1 py-1">
        {models.map((m) => (
          <ModelRow
            key={m.model_id}
            modelId={m.model_id}
            displayName={m.display_name}
            available={isModelAvailable(capability, m.model_id, state)}
            reason={modelUnavailableReason({
              typeOff,
              vendorAllOff,
              modelDisabled: state.disabled_model_ids.includes(m.model_id),
            })}
            onToggle={() => onToggleModel(m.model_id)}
          />
        ))}
      </div>
    </div>
  );
}
