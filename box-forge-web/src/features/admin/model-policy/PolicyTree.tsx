import { useMemo, useState } from "react";
import type { ModelCapability } from "../../../lib/types";
import { CapabilityGroup, type CapabilityVendorGroup } from "./components/CapabilityGroup";
import {
  policyStateFromTree,
  reducePolicyToggle,
  type PolicyAction,
  type PolicyCatalogModel,
  type PolicyState,
} from "./policyReducer";
import type { PolicyTreeOut } from "./types";
import { useUpdateModelPolicy } from "./useModelPolicy";

const CAP_ORDER: ModelCapability[] = ["image", "video", "digital_human", "audio", "text"];

/** 树 → 目录（reducer 批量操作要全集，不只可用的）。 */
function catalogFromTree(tree: PolicyTreeOut): PolicyCatalogModel[] {
  return tree.models.map((m) => ({
    model_id: m.model_id,
    capability: m.capability as ModelCapability,
    vendor: m.vendor,
  }));
}

/** 按 能力类型 → 厂商 分组（保留树里出现顺序，厂商内保模型顺序）。 */
function groupByCapability(tree: PolicyTreeOut): Map<ModelCapability, CapabilityVendorGroup[]> {
  const byCap = new Map<ModelCapability, Map<string, CapabilityVendorGroup>>();
  for (const m of tree.models) {
    const cap = m.capability as ModelCapability;
    if (!byCap.has(cap)) byCap.set(cap, new Map());
    const vendors = byCap.get(cap)!;
    if (!vendors.has(m.vendor)) vendors.set(m.vendor, { vendor: m.vendor, models: [] });
    vendors.get(m.vendor)!.models.push({ model_id: m.model_id, display_name: m.display_name });
  }
  const out = new Map<ModelCapability, CapabilityVendorGroup[]>();
  for (const [cap, vendors] of byCap) out.set(cap, [...vendors.values()]);
  return out;
}

interface Props {
  secondaryTeamId: string;
  tree: PolicyTreeOut;
}

export function PolicyTree({ secondaryTeamId, tree }: Props) {
  const update = useUpdateModelPolicy(secondaryTeamId);
  const catalog = useMemo(() => catalogFromTree(tree), [tree]);
  const grouped = useMemo(() => groupByCapability(tree), [tree]);

  // 本地编辑态：从树重建。树引用变了（切团队 / 服务端校准回来）就在渲染期重新播种——
  // React 推荐的「prop 变化派生 state」范式，避免 effect 里 setState 的级联渲染。
  // 乐观更新已先行写缓存，这里以缓存里的最新树为权威保持同步。
  const [seededTree, setSeededTree] = useState<PolicyTreeOut>(tree);
  const [state, setState] = useState<PolicyState>(() => policyStateFromTree(tree));
  if (seededTree !== tree) {
    setSeededTree(tree);
    setState(policyStateFromTree(tree));
  }

  const dispatch = (action: PolicyAction) => {
    const next = reducePolicyToggle(state, action, catalog);
    setState(next);
    update.mutate({
      default_new_models: next.default_new_models,
      disabled_model_ids: next.disabled_model_ids,
    });
  };

  const presentCaps = CAP_ORDER.filter((c) => (grouped.get(c)?.length ?? 0) > 0);

  return (
    <div className="flex flex-col gap-4">
      {presentCaps.map((cap) => (
        <CapabilityGroup
          key={cap}
          capability={cap}
          vendorGroups={grouped.get(cap) ?? []}
          state={state}
          onToggleType={() => dispatch({ type: "toggle-type", capability: cap })}
          onToggleVendor={(vendor) => dispatch({ type: "toggle-vendor", capability: cap, vendor })}
          onToggleModel={(modelId) => dispatch({ type: "toggle-model", capability: cap, modelId })}
        />
      ))}
    </div>
  );
}
