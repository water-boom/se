import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

export const bannerVariants = cva(
  'flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed',
  {
    variants: {
      variant: {
        info: 'border-status-info/30 bg-status-info/10 text-status-info',
        warning: 'border-status-warning/30 bg-status-warning/10 text-status-warning',
        danger: 'border-status-danger/30 bg-status-danger/10 text-status-danger',
        neutral: 'border-line bg-subtle text-ink-muted',
        accent: 'border-accent-border bg-accent-soft text-accent',
      },
    },
    defaultVariants: {
      variant: 'info',
    },
  },
);

export interface BannerProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'>,
    VariantProps<typeof bannerVariants> {
  icon?: React.ReactNode;
  title?: React.ReactNode;
  action?: React.ReactNode;
}

export const Banner = React.forwardRef<HTMLDivElement, BannerProps>(
  ({ className, variant = 'info', icon, title, action, children, role, ...props }, ref) => (
    <div
      ref={ref}
      role={role ?? (variant === 'danger' ? 'alert' : 'status')}
      className={cn(bannerVariants({ variant }), className)}
      {...props}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        {icon && (
          <span className="mt-[1px] flex shrink-0 items-center justify-center" aria-hidden="true">
            {icon}
          </span>
        )}
        <div className="min-w-0 flex-1">
          {title && <div className="font-semibold leading-snug">{title}</div>}
          {children && <div className={title ? 'mt-0.5 opacity-95' : undefined}>{children}</div>}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
    </div>
  ),
);
Banner.displayName = 'Banner';
