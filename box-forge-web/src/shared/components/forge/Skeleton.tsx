import type { HTMLAttributes } from "react";
import { cx } from "./utils";

export function Skeleton({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx("skeleton-forge rounded-lg", className)} {...rest} />;
}
