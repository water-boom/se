import * as React from 'react';
import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check, Minus } from 'lucide-react';
import { cn } from '../../lib/utils';

export const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      'nt-focus peer flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-control bg-surface text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-accent-btn data-[state=checked]:bg-accent-btn data-[state=indeterminate]:border-accent-btn data-[state=indeterminate]:bg-accent-btn',
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className="group flex items-center justify-center text-current">
      <Check size={11} strokeWidth={2.5} className="group-data-[state=indeterminate]:hidden" aria-hidden="true" />
      <Minus size={11} strokeWidth={2.5} className="hidden group-data-[state=indeterminate]:block" aria-hidden="true" />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;
