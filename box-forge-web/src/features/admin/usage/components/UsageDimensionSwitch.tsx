import { FolderKanban, Building2, UserRound } from "lucide-react";
import { ToggleGroup } from "../../../../shared/components/forge";
import type { UsageDimension } from "../types";

interface Props {
  dimension: UsageDimension;
  onChange: (d: UsageDimension) => void;
}

const OPTIONS: Array<{
  value: UsageDimension;
  label: string;
  Icon: typeof FolderKanban;
}> = [
  { value: "project", label: "按项目", Icon: FolderKanban },
  { value: "team", label: "按团队", Icon: Building2 },
  { value: "user", label: "按个人", Icon: UserRound },
];

/**
 * 统计维度切换 —— mirror discover KindSegmented 视觉。
 * 切换换 query（dimension 入 query key），行内已含四时间窗计数。
 */
export function UsageDimensionSwitch({ dimension, onChange }: Props) {
  return (
    <ToggleGroup
      value={dimension}
      onValueChange={onChange}
      options={OPTIONS}
      ariaLabel="按维度统计"
      className="shrink-0"
    />
  );
}
