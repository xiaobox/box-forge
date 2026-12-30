import { ImageIcon, Activity } from "lucide-react";
import { ToggleGroup } from "../../../../shared/components/forge";
import type { UsageMetric } from "../types";

interface Props {
  metric: UsageMetric;
  onChange: (metric: UsageMetric) => void;
}

const OPTIONS: Array<{
  value: UsageMetric;
  label: string;
  Icon: typeof ImageIcon;
}> = [
  { value: "asset", label: "作品", Icon: ImageIcon },
  { value: "task", label: "任务", Icon: Activity },
];

export function UsageMetricSwitch({ metric, onChange }: Props) {
  return (
    <ToggleGroup
      value={metric}
      onValueChange={onChange}
      options={OPTIONS}
      ariaLabel="统计口径"
      className="shrink-0"
    />
  );
}
