import { useState } from "react";
import { AudioLines, ChevronDown, FileText, Film, ImageIcon, UserRound } from "lucide-react";
import type { ModelCapability } from "../../../../lib/types";
import type { PolicyState } from "../policyReducer";
import { isCapabilityOpen, isModelAvailable } from "../policyReducer";
import { PolicyToggle } from "./PolicyToggle";
import { VendorGroup, type VendorModel } from "./VendorGroup";

const CAP_META: Record<ModelCapability, { label: string; Icon: typeof ImageIcon }> = {
  image: { label: "图片", Icon: ImageIcon },
  video: { label: "视频", Icon: Film },
  digital_human: { label: "数字人", Icon: UserRound },
  audio: { label: "语音", Icon: AudioLines },
  text: { label: "文本", Icon: FileText },
};

export interface CapabilityVendorGroup {
  vendor: string;
  models: VendorModel[];
}

interface Props {
  capability: ModelCapability;
  vendorGroups: CapabilityVendorGroup[];
  state: PolicyState;
  onToggleType: () => void;
  onToggleVendor: (vendor: string) => void;
  onToggleModel: (modelId: string) => void;
}

export function CapabilityGroup({
  capability,
  vendorGroups,
  state,
  onToggleType,
  onToggleVendor,
  onToggleModel,
}: Props) {
  const { label, Icon } = CAP_META[capability];
  const [open, setOpen] = useState(true);

  const allModels = vendorGroups.flatMap((g) => g.models);
  const total = allModels.length;
  const availableCount = allModels.filter((m) => isModelAvailable(capability, m.model_id, state)).length;
  const typeOff = !isCapabilityOpen(capability, state);
  // 父级开关按「实际可用数」而非仅 flag 显示，避免 §4.2「flag=true 但现有全关」时
  // 仍显示开启却 0/N 可用的误导。文案统一为开启/关闭状态，策略来源交给数量表达。
  const noneAvailable = availableCount === 0;
  const partial = availableCount > 0 && availableCount < total;
  const statusText = noneAvailable ? "已关闭" : partial ? "部分开启" : "已开启";

  return (
    <section className="overflow-hidden rounded-2xl border border-border dark:bg-surface dark:shadow-elev-1">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5">
        {/* 整条横条都是展开/收起触发区（button 撑满 flex-1）；开关作为兄弟节点留在
            button 外，点击不会冒泡触发折叠，故无需 stopPropagation 即互不干扰。 */}
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="group -mx-2 -my-1.5 flex flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2/70"
        >
          <span
            className={
              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg " +
              (noneAvailable ? "bg-surface-3 text-fg-subtle" : "bg-ember-500/12 text-ember-400")
            }
          >
            <Icon size={16} strokeWidth={2} />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-fg">{label}</span>
            <span className="block text-2xs text-fg-subtle">
              可用模型 {availableCount}/{total}
            </span>
          </span>
          <ChevronDown
            size={15}
            className={
              "shrink-0 text-fg-subtle transition-transform duration-short group-hover:text-fg-muted " +
              (open ? "" : "-rotate-90")
            }
          />
          <span className="ml-auto pl-2 text-xs text-fg-muted">{statusText}</span>
        </button>

        <PolicyToggle
          on={!noneAvailable}
          indeterminate={partial}
          onToggle={onToggleType}
          label={`${label}类型`}
          size="md"
        />
      </header>

      {open && (
        <div className="flex flex-col gap-2.5 border-t border-border/60 bg-surface-2/20 p-3">
          {vendorGroups.map((g) => (
            <VendorGroup
              key={g.vendor}
              capability={capability}
              vendor={g.vendor}
              models={g.models}
              state={state}
              typeOff={typeOff}
              onToggleVendor={() => onToggleVendor(g.vendor)}
              onToggleModel={onToggleModel}
            />
          ))}
        </div>
      )}
    </section>
  );
}
