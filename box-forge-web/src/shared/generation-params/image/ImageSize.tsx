import { useId } from "react";
import { Input, ParamChipGroup } from "../../components/forge";
import { imageSizeError } from "../lib/imagePolicy";
import type { ImageParamsProps } from "./ImageParams";

/** Models with a custom-size policy keep the entered value, including incomplete drafts. */
export function ImageSize({ model, value, onChange, variant }: ImageParamsProps) {
  const id = useId();
  const policy = model.image_size_policy!;
  const size = value.params.size ?? model.default_params.size ?? model.supported_params.size?.[0];
  const custom = typeof size === "string" && !model.supported_params.size?.includes(size);
  const error = imageSizeError(model, size);
  const update = (next: string) => onChange({ ...value, params: { ...value.params, size: next } });
  return <div className="flex flex-col gap-2">
    <ParamChipGroup name="size" options={model.supported_params.size ?? policy.presets} value={size as string}
      onChange={(next) => update(String(next))} variant={variant} />
    <div className={variant === "compact" ? "flex flex-col gap-1.5" : "flex items-start gap-3"}>
      <label htmlFor={id} className={variant === "compact" ? "text-xs font-medium text-fg-muted" : "w-20 shrink-0 pt-1.5 text-sm font-medium text-fg"}>自定义尺寸</label>
      <div className="w-full max-w-[420px]">
        <Input id={id} dense={variant === "compact"} value={custom ? String(size) : ""} placeholder="例如 768x1024"
          onChange={(e) => update(e.target.value)} aria-invalid={!!error || undefined} />
        {error && <p role="alert" className="mt-1 text-2xs text-error">{error}</p>}
      </div>
    </div>
  </div>;
}
