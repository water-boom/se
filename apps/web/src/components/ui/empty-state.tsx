import * as React from 'react';
import { cn } from '../../lib/utils';

export interface EmptyStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  compact?: boolean;
}

export const EmptyState = React.forwardRef<HTMLDivElement, EmptyStateProps>(
  ({ className, icon, title, description, action, compact = false, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'px-4 py-6' : 'px-6 py-12',
        className,
      )}
      {...props}
    >
      {icon && (
        <div
          className={cn(
            'mb-3 flex items-center justify-center rounded-lg border border-line bg-subtle text-ink-subtle',
            compact ? 'h-9 w-9' : 'h-11 w-11',
          )}
          aria-hidden="true"
        >
          {icon}
        </div>
      )}
      <div className={cn('font-medium text-ink', compact ? 'text-xs' : 'text-sm')}>{title}</div>
      {description && (
        <p
          className={cn(
            'mt-1 max-w-sm leading-relaxed text-ink-muted',
            compact ? 'text-[11.5px]' : 'text-xs',
          )}
        >
          {description}
        </p>
      )}
      {action && <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  ),
);
EmptyState.displayName = 'EmptyState';
