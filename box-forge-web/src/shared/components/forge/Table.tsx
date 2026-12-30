import { forwardRef } from "react";
import type { HTMLAttributes, TableHTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cx } from "./utils";

export function TableContainer({
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx("overflow-x-auto rounded-xl border border-border", className)} {...rest}>
      {children}
    </div>
  );
}

export const Table = forwardRef<HTMLTableElement, TableHTMLAttributes<HTMLTableElement>>(
  ({ className, ...rest }, ref) => (
    <table ref={ref} className={cx("w-full border-collapse text-sm", className)} {...rest} />
  ),
);
Table.displayName = "Table";

export const TableHead = forwardRef<HTMLTableSectionElement, HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...rest }, ref) => (
    <thead ref={ref} className={cx("text-left text-xs font-medium uppercase tracking-[0.08em] text-fg-subtle", className)} {...rest} />
  ),
);
TableHead.displayName = "TableHead";

export const TableBody = forwardRef<HTMLTableSectionElement, HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...rest }, ref) => <tbody ref={ref} className={className} {...rest} />,
);
TableBody.displayName = "TableBody";

export const TableRow = forwardRef<HTMLTableRowElement, HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...rest }, ref) => (
    <tr
      ref={ref}
      className={cx("border-b border-border/60 last:border-0 transition-colors duration-instant hover:bg-surface-2/50", className)}
      {...rest}
    />
  ),
);
TableRow.displayName = "TableRow";

export const TableHeaderRow = forwardRef<HTMLTableRowElement, HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...rest }, ref) => (
    <tr ref={ref} className={cx("border-b border-border bg-surface-2", className)} {...rest} />
  ),
);
TableHeaderRow.displayName = "TableHeaderRow";

export const TableHeaderCell = forwardRef<HTMLTableCellElement, ThHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...rest }, ref) => (
    <th ref={ref} className={cx("px-4 py-3 font-medium", className)} {...rest} />
  ),
);
TableHeaderCell.displayName = "TableHeaderCell";

export const TableCell = forwardRef<HTMLTableCellElement, TdHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...rest }, ref) => (
    <td ref={ref} className={cx("px-4 py-3", className)} {...rest} />
  ),
);
TableCell.displayName = "TableCell";
