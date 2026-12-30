import { Input } from "../../components/forge";

export function NumberField({
  label,
  value,
  onChange,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  suffix?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs font-medium text-fg-muted">{label}</span>
      <div className="flex items-center gap-2">
        {/* forge Input 内建 w-full；宽度类不按 class 顺序解析，用固定宽容器 clamp 尺寸 */}
        <div className="w-24">
          <Input
            compact
            type="number"
            value={Number.isFinite(value) ? value : 0}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) onChange(n);
            }}
          />
        </div>
        {suffix && <span className="w-6 text-2xs text-fg-subtle">{suffix}</span>}
      </div>
    </div>
  );
}
