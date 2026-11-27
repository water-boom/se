import { cn } from '../lib/utils';

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[6px] border-[1.25px] border-ink bg-transparent text-ink',
        className,
      )}
      aria-hidden="true"
    >
      <svg className="h-[14px] w-[14px]" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35">
        <rect x="2" y="2" width="12" height="12" rx="1.5" />
        <line x1="6" y1="2" x2="6" y2="14" />
        <line x1="8.5" y1="6" x2="11.5" y2="6" />
        <line x1="8.5" y1="9.5" x2="11.5" y2="9.5" />
      </svg>
    </span>
  );
}
