import { SearchInput } from "../../../../shared/components/forge";

interface Props {
  value: string;
  onChange: (value: string) => void;
}

/**
 * 按姓名过滤已加载的个人维度明细行（纯前端过滤；范围内零产出成员后端已补成全 0 行，同样能搜到）。
 */
export function UserSearchInput({ value, onChange }: Props) {
  return (
    <SearchInput
      role="searchbox"
      aria-label="按姓名搜索成员"
      placeholder="搜索成员"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 w-48 rounded-lg border-border pl-8 focus:border-ember-400 focus:ring-ember-400/30"
      iconClassName="left-3"
    />
  );
}
