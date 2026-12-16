import { cn } from '../lib/utils';

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent',
        className,
      )}
      aria-hidden="true"
    >
      <svg className="h-[22px] w-[22px]" viewBox="0 0 32 32" fill="currentColor" focusable="false">
        <path d="M5 25V8l6-3v17l-6 3Z" />
        <path d="m11 5 10 12v10L11 15V5Z" opacity=".68" />
        <path d="M21 27V10l6-3v17l-6 3Z" />
      </svg>
    </span>
  );
}
