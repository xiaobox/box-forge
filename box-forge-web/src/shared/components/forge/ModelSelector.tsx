import type { GenerationKind, ModelInfo } from "../../../lib/types";
import {
  ProviderChip,
  ProviderIcon,
  getProviderMeta,
} from "./ProviderIcon";
import { isSelectableModel } from "./modelVisibility";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
} from "./Select";

interface Props {
  models: ModelInfo[];
  value: string;
  onChange: (id: string) => void;
  /** 单值或数组——视频页要在一个 selector 里同时混排 t2v + i2v 模型。 */
  kind: GenerationKind | GenerationKind[];
  /** page = 生成页（h-12 trigger + model_id 等宽行）；compact = 画布浮层（h-9 与其他紧凑控件等高，隐藏 model_id）。 */
  variant?: "page" | "compact";
}

/**
 * Group models by *brand* family rather than backend gateway. Backend reports
 * `provider_name` like "ucloud_image" / "ucloud_video" — uniform — so we infer
 * the brand from the model_id prefix and group by that for nicer presentation.
 */
function brandFamily(modelId: string): string {
  const meta = getProviderMeta(modelId);
  return meta.label;
}

export function ModelSelector({ models, value, onChange, kind, variant = "page" }: Props) {
  const kinds = Array.isArray(kind) ? kind : [kind];
  const filtered = models.filter(
    (m) => kinds.includes(m.kind) && isSelectableModel(m.model_id),
  );
  const selected = filtered.find((m) => m.model_id === value);

  const groups = new Map<string, ModelInfo[]>();
  for (const m of filtered) {
    const family = brandFamily(m.model_id);
    if (!groups.has(family)) groups.set(family, []);
    groups.get(family)!.push(m);
  }

  // Radix Select 内部维护一个隐藏原生 <select>(BubbleSelect,给原生表单用)。当
  // controlled `value` 被程序化(非用户点击)切到一个"此刻尚未挂载进 <SelectItem>
  // 集合"的 model_id 时(典型场景:冷加载深链 —— models 查询刚落地就紧接着 setModelId
  // 到一个从未展开过下拉的目标 model,SelectContent 因未 forceMount 从未渲染过
  // <SelectItem>),浏览器对原生 <select> 赋值一个不在当前 <option> 集合里的值会静默
  // 复位选中项,并触发一次原生 change 事件,冒泡成 Radix 的 onValueChange("")——
  // 这不是真实用户操作(UI 里没有"取消选择模型"这个语义,SelectItem 恒非空 value),
  // 必须在这里挡掉,否则会把父级 modelId 状态踩回空串,连带触发 auto-select effect
  // 把选择打回 compatibleModels[0](复现:冷加载 ?editAsset= 深链模型始终跳不到目标
  // model)。真实用户交互 Radix 永远传非空 value,不影响正常选择。
  return (
    <Select
      value={value}
      onValueChange={(v) => {
        if (v) onChange(v);
      }}
    >
      <SelectTrigger
        className={
          variant === "compact"
            ? "inline-flex w-full items-center justify-between gap-2 rounded-md border border-border bg-surface-2/70 pl-2 pr-2.5 text-fg transition-colors duration-instant hover:border-border-strong/70 hover:bg-surface-2 focus:outline-none focus-visible:border-ember-500/60 focus-visible:ring-2 focus-visible:ring-ember-500/30 disabled:opacity-60"
            : "inline-flex h-12 w-full items-center justify-between gap-3 rounded-md border border-border bg-surface-2/70 pl-2 pr-3 text-fg transition-colors duration-instant hover:border-border-strong/70 hover:bg-surface-2 focus:outline-none focus-visible:border-ember-500/60 focus-visible:ring-2 focus-visible:ring-ember-500/30 disabled:opacity-60"
        }
        size={variant === "compact" ? "sm" : "md"}
        disabled={filtered.length === 0}
        data-param-variant={variant === "compact" ? "compact" : undefined}
      >
        {variant === "compact" ? (
          <span className="flex min-w-0 items-center gap-2 text-left">
            {selected && <ProviderChip modelId={selected.model_id} size={12} />}
            <span className="truncate text-sm font-medium">
              {selected?.display_name ?? "选择模型"}
            </span>
          </span>
        ) : (
          <span className="flex min-w-0 items-center gap-2.5 text-left">
            {selected && <ProviderChip modelId={selected.model_id} size={14} />}
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium">
                {selected?.display_name ?? "选择模型"}
              </span>
              {selected && (
                <span className="truncate font-mono text-[10px] text-fg-subtle">
                  {selected.model_id}
                </span>
              )}
            </span>
          </span>
        )}
      </SelectTrigger>
      <SelectContent className="max-h-[440px] py-1.5">
        {Array.from(groups.entries()).map(([family, list], i) => (
          <SelectGroup key={family}>
            {i > 0 && <SelectSeparator />}
            <SelectLabel className="flex items-center gap-1.5 text-[10px]">
              <ProviderIcon modelId={list[0].model_id} size={10} />
              {family}
            </SelectLabel>
            {list.map((m) => (
              <SelectItem
                key={m.model_id}
                value={m.model_id}
                className="flex-col items-start gap-0.5 px-2.5 py-2 pr-8"
              >
                <span className="flex w-full min-w-0 items-center gap-2">
                  <ProviderChip modelId={m.model_id} size={11} />
                  <span className="truncate text-sm font-medium">
                    {m.display_name}
                  </span>
                </span>
                {m.description && (
                  <span className="line-clamp-2 pl-[26px] text-2xs leading-relaxed text-fg-muted">
                    {m.description}
                  </span>
                )}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
