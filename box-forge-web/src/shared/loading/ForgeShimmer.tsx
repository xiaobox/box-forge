import type { HTMLAttributes } from "react";

interface Props extends HTMLAttributes<HTMLDivElement> {}

export function ForgeShimmer({ className = "", ...rest }: Props) {
  return <div className={`skeleton-forge rounded-lg ${className}`} {...rest} />;
}
