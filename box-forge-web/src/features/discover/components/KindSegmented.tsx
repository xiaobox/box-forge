import { Layers3, ImageIcon, Film, UserRound } from "lucide-react";
import { ToggleGroup, type ToggleOption } from "../../../shared/components/forge/ToggleGroup";
import type { DiscoverKind } from "../hooks/useDiscoverFilters";

interface Props {
  kind: DiscoverKind;
  onChange: (k: DiscoverKind) => void;
}

const OPTIONS: Array<ToggleOption<DiscoverKind>> = [
  { value: "all", label: "全部", Icon: Layers3 },
  { value: "image", label: "图片", Icon: ImageIcon },
  { value: "video", label: "视频", Icon: Film },
  { value: "digital_human", label: "数字人", Icon: UserRound },
];

export function KindSegmented({ kind, onChange }: Props) {
  return (
    <ToggleGroup
      value={kind}
      onValueChange={onChange}
      options={OPTIONS}
      ariaLabel="按类型筛选"
    />
  );
}
