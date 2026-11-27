import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 text-[11px] font-medium transition-colors',
  {
    variants: {
      variant: {
        neutral: 'border-line bg-surface text-ink-muted',
        subtle: 'border-line bg-subtle text-ink-muted',
        accent: 'border-accent-border bg-accent-soft text-accent',
        ready: 'border-status-ready/30 bg-status-ready/10 text-status-ready',
        wip: 'border-status-wip/30 bg-status-wip/10 text-status-wip',
        danger: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300',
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
