import * as React from 'react';
import { cn } from '../../lib/utils';

export const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'rounded-lg border border-line bg-surface text-ink',
        className,
      )}
      {...props}
    />
  ),
);
Card.displayName = 'Card';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'nt-focus flex h-8 w-full min-w-0 rounded-md border border-control bg-surface px-3 py-1.5 text-[13px] text-ink placeholder:text-ink-subtle transition-colors focus:border-focus disabled:cursor-not-allowed disabled:opacity-55',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'nt-focus flex min-h-[72px] w-full min-w-0 rounded-md border border-control bg-surface px-3 py-2 text-[13px] text-ink placeholder:text-ink-subtle transition-colors focus:border-focus disabled:cursor-not-allowed disabled:opacity-55',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';
