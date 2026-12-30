import { ProviderChip } from "../../../../shared/components/forge/ProviderIcon";
import { Select, SelectContent, SelectItem, SelectTrigger } from "../../../../shared/components/forge/Select";
import { cx } from "../../../../shared/components/forge/utils";

export interface SeriesOption {
  id: string;
  name: string;
  /** 取厂商图标用的一个具体模型 id。 */
  iconModelId: string | null;
}

interface Props {
  value: string | null;
  options: SeriesOption[];
  /** 节点选着、但不在这次可选列表里的系列（目录里还有，只是与当前组合不兼容）：照样显示它的名字。 */
  current?: SeriesOption;
  onChange: (id: string) => void;
}

/**
 * 图片 / 视频的模型系列（spec §3.2 / 第一部分 C3）：厂商图标 + 名称。节点存的系列被过滤掉但目录里还有时照样显示
 * （不兼容的原因由调用方在下方说明）；目录里也没有时说「不可用」。
 */
export function SeriesSelect({ value, options, current: fallback, onChange }: Props) {
  const listed = options.find((o) => o.id === value);
  const current = listed ?? (fallback?.id === value ? fallback : undefined);
  return (
    <Select
      value={listed?.id ?? ""}
      onValueChange={(next) => {
        if (next) onChange(next);
      }}
    >
      <SelectTrigger size="sm" aria-label="模型" className="w-full">
        <span className="flex min-w-0 items-center gap-2">
          {current?.iconModelId && <ProviderChip modelId={current.iconModelId} size={12} />}
          <span className={cx("truncate text-sm", current ? "font-medium text-fg" : "text-fg-subtle")}>
            {current?.name ?? (value ? "当前模型不可用，请重新选择" : "选择模型")}
          </span>
        </span>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            <span className="flex min-w-0 items-center gap-2">
              {option.iconModelId && <ProviderChip modelId={option.iconModelId} size={11} />}
              <span className="truncate">{option.name}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
