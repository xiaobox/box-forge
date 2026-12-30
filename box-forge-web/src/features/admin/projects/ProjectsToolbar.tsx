import { Plus } from "lucide-react";
import { Button, SearchInput, ToggleGroup } from "../../../shared/components/forge";

type StatusFilter = "all" | "active" | "disabled";

interface Props {
  search: string;
  onSearchChange: (v: string) => void;
  status: StatusFilter;
  onStatusChange: (v: StatusFilter) => void;
  onCreate: () => void;
}

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "全部" },
  { value: "active", label: "启用" },
  { value: "disabled", label: "停用" },
];

export function ProjectsToolbar({
  search,
  onSearchChange,
  status,
  onStatusChange,
  onCreate,
}: Props) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative max-w-xs flex-1">
          <SearchInput
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜索项目名称…"
          />
        </div>

        <ToggleGroup
          value={status}
          onValueChange={onStatusChange}
          options={STATUS_OPTIONS}
          ariaLabel="按状态筛选"
          className="self-start"
        />
      </div>

      <Button
        type="button"
        onClick={onCreate}
        variant="forge"
        size="sm"
        iconLeft={<Plus size={15} strokeWidth={2} />}
        className="self-start rounded-[10px]"
      >
        新建项目
      </Button>
    </div>
  );
}
