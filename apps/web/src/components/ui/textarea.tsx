import * as React from 'react';
import { cn } from '../../lib/utils';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  uiSize?: 'sm' | 'md';
  invalid?: boolean;
}

const TEXTAREA_SIZE_CLASSES: Record<NonNullable<TextareaProps['uiSize']>, string> = {
  sm: 'min-h-[60px] px-2.5 py-1.5 text-[11.5px]',
  md: 'min-h-[72px] px-3 py-2 text-xs',
};

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, uiSize = 'md', invalid = false, 'aria-invalid': ariaInvalidProp, ...props }, ref) => {
    const isInvalid = invalid || ariaInvalidProp === true || ariaInvalidProp === 'true';

    return (
      <textarea
        ref={ref}
        aria-invalid={isInvalid ? true : ariaInvalidProp}
        className={cn(
          'nt-focus flex w-full rounded-md border bg-surface text-ink placeholder:text-ink-subtle transition-colors focus:outline-none disabled:cursor-not-allowed disabled:opacity-55',
          TEXTAREA_SIZE_CLASSES[uiSize],
          isInvalid
            ? 'border-status-danger focus:border-status-danger'
            : 'border-control focus:border-focus',
          className,
        )}
        {...props}
      />
    );
  },
);
Textarea.displayName = 'Textarea';
