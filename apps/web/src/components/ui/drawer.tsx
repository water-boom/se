import * as React from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  SheetContent,
} from './dialog';
import { Button } from './button';

export const Drawer = Dialog;
export const DrawerTrigger = DialogTrigger;
export const DrawerClose = DialogClose;

export interface DrawerContentProps
  extends React.ComponentPropsWithoutRef<typeof SheetContent> {}

export const DrawerContent = React.forwardRef<
  React.ElementRef<typeof SheetContent>,
  DrawerContentProps
>(({ className, ...props }, ref) => (
  <SheetContent ref={ref} className={className} {...props} />
));
DrawerContent.displayName = 'DrawerContent';

export interface DrawerHeaderProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  showClose?: boolean;
  closeLabel?: string;
  onClose?: () => void;
}

export const DrawerHeader = React.forwardRef<HTMLDivElement, DrawerHeaderProps>(
  (
    {
      className,
      title,
      description,
      icon,
      actions,
      showClose = true,
      closeLabel = '关闭',
      onClose,
      ...props
    },
    ref,
  ) => (
    <div
      ref={ref}
      className={cn(
        'flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-3.5',
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        {icon && (
          <span
            className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-subtle text-ink-muted"
            aria-hidden="true"
          >
            {icon}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <DialogTitle className="truncate text-sm font-semibold text-ink">{title}</DialogTitle>
          {description && (
            <DialogDescription className="mt-0.5 text-[11.5px] leading-snug text-ink-muted">
              {description}
            </DialogDescription>
          )}
        </div>
      </div>
      {(actions || showClose) && (
        <div className="flex shrink-0 items-center gap-1">
          {actions}
          {showClose && (
            <DialogClose asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={closeLabel}
                onClick={onClose}
              >
                <X size={14} />
              </Button>
            </DialogClose>
          )}
        </div>
      )}
    </div>
  ),
);
DrawerHeader.displayName = 'DrawerHeader';

export const DrawerBody = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-4', className)}
    {...props}
  />
));
DrawerBody.displayName = 'DrawerBody';

export const DrawerFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      'flex shrink-0 items-center justify-end gap-2 border-t border-line bg-sidebar/50 px-5 py-3',
      className,
    )}
    {...props}
  />
));
DrawerFooter.displayName = 'DrawerFooter';
