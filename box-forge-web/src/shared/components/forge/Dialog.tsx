import { forwardRef } from "react";
import type { ComponentPropsWithoutRef, ElementRef, ReactNode } from "react";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cx } from "./utils";

type DialogSize = "sm" | "md" | "lg" | "xl";

const widthClasses: Record<DialogSize, string> = {
  sm: "max-w-[440px]",
  md: "max-w-[480px]",
  lg: "max-w-[540px]",
  xl: "max-w-3xl",
};

const overlayClass =
  "fixed inset-0 z-50 bg-bg/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0";

const contentClass =
  "fixed left-1/2 top-1/2 z-50 w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[18px] border border-border bg-surface shadow-elev-3 outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95";

export const forgeDialogCloseButtonClass =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-surface-2/75 text-fg-muted ring-1 ring-border/35 transition-[background-color,color,box-shadow,transform] duration-instant hover:bg-surface-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500/40 active:scale-[0.98]";

interface DialogContentProps
  extends ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  size?: DialogSize;
  hideClose?: boolean;
}

export const ForgeDialogRoot = DialogPrimitive.Root;
export const ForgeDialogClose = DialogPrimitive.Close;
export const ForgeDialogTitle = DialogPrimitive.Title;
export const ForgeDialogDescription = DialogPrimitive.Description;

export const ForgeDialogCloseButton = forwardRef<
  HTMLButtonElement,
  ComponentPropsWithoutRef<"button">
>(({ className, children, type = "button", "aria-label": ariaLabel = "关闭", ...props }, ref) => (
  <button
    ref={ref}
    type={type}
    aria-label={ariaLabel}
    className={cx(forgeDialogCloseButtonClass, className)}
    {...props}
  >
    {children ?? <X size={18} strokeWidth={1.9} />}
  </button>
));
ForgeDialogCloseButton.displayName = "ForgeDialogCloseButton";

export const ForgeDialogContent = forwardRef<
  ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ size = "md", hideClose = false, className, children, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className={overlayClass} />
    <DialogPrimitive.Content
      ref={ref}
      className={cx(contentClass, widthClasses[size], className)}
      {...props}
    >
      {!hideClose && (
        <DialogPrimitive.Close asChild>
          <ForgeDialogCloseButton className="absolute right-4 top-4 z-10" />
        </DialogPrimitive.Close>
      )}
      {children}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
ForgeDialogContent.displayName = "ForgeDialogContent";

export function ForgeDialogHeader({
  icon,
  title,
  description,
  children,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex items-start gap-3", className)}>
      {icon && (
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-2 text-ember-text">
          {icon}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <DialogPrimitive.Title className="font-display text-lg font-bold tracking-tight text-fg">
          {title}
        </DialogPrimitive.Title>
        {description && (
          <DialogPrimitive.Description className="mt-1 text-xs leading-relaxed text-fg-muted">
            {description}
          </DialogPrimitive.Description>
        )}
        {children}
      </div>
    </div>
  );
}

export function ForgeDialogBody({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={cx("px-6 py-6 sm:px-8 sm:py-7", className)}>{children}</div>;
}

export function ForgeDialogFooter({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cx("flex items-center justify-end gap-4 pt-1", className)}>
      {children}
    </div>
  );
}

interface AlertDialogContentProps
  extends ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Content> {
  size?: DialogSize;
}

export const ForgeAlertDialogRoot = AlertDialogPrimitive.Root;
export const ForgeAlertDialogCancel = AlertDialogPrimitive.Cancel;
export const ForgeAlertDialogTitle = AlertDialogPrimitive.Title;
export const ForgeAlertDialogDescription = AlertDialogPrimitive.Description;

export const ForgeAlertDialogContent = forwardRef<
  ElementRef<typeof AlertDialogPrimitive.Content>,
  AlertDialogContentProps
>(({ size = "md", className, children, ...props }, ref) => (
  <AlertDialogPrimitive.Portal>
    <AlertDialogPrimitive.Overlay className={overlayClass} />
    <AlertDialogPrimitive.Content
      ref={ref}
      className={cx(contentClass, widthClasses[size], className)}
      {...props}
    >
      {children}
    </AlertDialogPrimitive.Content>
  </AlertDialogPrimitive.Portal>
));
ForgeAlertDialogContent.displayName = "ForgeAlertDialogContent";
