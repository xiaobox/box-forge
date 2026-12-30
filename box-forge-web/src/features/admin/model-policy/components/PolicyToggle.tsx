import { Switch } from "../../../../shared/components/forge";

/**
 * 工坊风开关：开=ember 实心轨道，关=中性轨道。点即生效（无保存键，ADR-7）。
 * 复用于能力类型 / 厂商 / 单模型三级，靠 size 区分层级。
 */
interface Props {
  on: boolean;
  /** 三态父级开关的「部分启用」态（仅类型级用）：视觉半填，区别于全开。 */
  indeterminate?: boolean;
  onToggle: () => void;
  label: string;
  size?: "sm" | "md";
  disabled?: boolean;
}

export function PolicyToggle({
  on,
  indeterminate = false,
  onToggle,
  label,
  size = "md",
  disabled = false,
}: Props) {
  return (
    <Switch
      checked={on}
      indeterminate={indeterminate}
      onCheckedChange={onToggle}
      label={label}
      size={size}
      disabled={disabled}
    />
  );
}
