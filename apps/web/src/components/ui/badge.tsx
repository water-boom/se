import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-[5px] border px-1.5 py-0.5 text-xs font-medium',
  {
    variants: {
      variant: {
        neutral: 'border-line bg-surface text-ink-muted',
        subtle: 'border-line bg-subtle text-ink-muted',
        accent: 'border-accent-border bg-accent-soft text-accent',
        ready: 'border-status-ready/30 bg-status-ready/10 text-status-ready',
        wip: 'border-status-wip/30 bg-status-wip/10 text-status-wip',
        warning: 'border-status-warning/30 bg-status-warning/10 text-status-warning',
        info: 'border-status-info/30 bg-status-info/10 text-status-info',
        danger: 'border-status-danger/30 bg-status-danger/10 text-status-danger',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export function Kbd({ className, children, ...props }: React.HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        'inline-flex items-center justify-center rounded-[4px] border border-line bg-surface px-1.5 py-[1px] font-mono text-[10px] font-medium leading-[1.45] text-ink-subtle',
        className,
      )}
      {...props}
    >
      {children}
    </kbd>
  );
}
