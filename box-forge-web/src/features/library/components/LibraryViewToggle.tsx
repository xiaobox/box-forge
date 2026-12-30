import { LayoutGrid, Layers } from "lucide-react";
import { ToggleGroup, type ToggleOption } from "../../../shared/components/forge/ToggleGroup";
import type { LibraryViewMode } from "../hooks/useLibraryViewMode";

interface Props {
  viewMode: LibraryViewMode;
  onChange: (mode: LibraryViewMode) => void;
  /** 多选态下禁用切换,避免跨视图选择集语义漂移。 */
  disabled?: boolean;
}

export function LibraryViewToggle({ viewMode, onChange, disabled = false }: Props) {
  const options: Array<ToggleOption<LibraryViewMode>> = [
    {
      value: "single",
      label: "单件",
      Icon: LayoutGrid,
      disabled,
      title: disabled ? "先完成多选再切换" : undefined,
    },
    {
      value: "grouped",
      label: "成组",
      Icon: Layers,
      disabled,
      title: disabled ? "先完成多选再切换" : undefined,
    },
  ];

  return (
    <ToggleGroup
      value={viewMode}
      onValueChange={onChange}
      options={options}
      ariaLabel="作品展示方式"
    />
  );
}
