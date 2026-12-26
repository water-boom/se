import * as React from 'react';
import { cn } from '../../lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  uiSize?: 'sm' | 'md';
  invalid?: boolean;
  leadingIcon?: React.ReactNode;
  wrapperClassName?: string;
}

const INPUT_SIZE_CLASSES: Record<NonNullable<InputProps['uiSize']>, string> = {
  sm: 'h-7 px-2.5 py-1 text-[11.5px]',
  md: 'h-8 px-3 py-1.5 text-xs',
};

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      wrapperClassName,
      type = 'text',
      uiSize = 'md',
      invalid = false,
      leadingIcon,
      'aria-invalid': ariaInvalidProp,
      ...props
    },
    ref,
  ) => {
    const isInvalid = invalid || ariaInvalidProp === true || ariaInvalidProp === 'true';

    const inputElement = (
      <input
        ref={ref}
        type={type}
        aria-invalid={isInvalid ? true : ariaInvalidProp}
        className={cn(
          'nt-focus flex w-full rounded-md border bg-surface text-ink placeholder:text-ink-subtle transition-colors focus:outline-none disabled:cursor-not-allowed disabled:opacity-55',
          INPUT_SIZE_CLASSES[uiSize],
          isInvalid
            ? 'border-status-danger focus:border-status-danger'
            : 'border-control focus:border-focus',
          leadingIcon && (uiSize === 'sm' ? 'pl-7' : 'pl-8'),
          className,
        )}
        {...props}
      />
    );

    if (!leadingIcon) {
      return inputElement;
    }

    return (
      <div className={cn('relative flex w-full items-center', wrapperClassName)}>
        <span
          className="pointer-events-none absolute left-2.5 flex items-center text-ink-subtle"
          aria-hidden="true"
        >
          {leadingIcon}
        </span>
        {inputElement}
      </div>
    );
  },
);
Input.displayName = 'Input';
