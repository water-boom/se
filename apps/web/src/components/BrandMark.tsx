import { cn } from '../lib/utils';

export interface BrandMarkProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<NonNullable<BrandMarkProps['size']>, string> = {
  sm: 'h-5 w-5 rounded-[5px]',
  md: 'h-[26px] w-[26px] rounded-[6px]',
  lg: 'h-8 w-8 rounded-[7px]',
};

export function BrandMark({ className, size = 'md' }: BrandMarkProps) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center border-[1.25px] border-ink bg-transparent text-ink',
        SIZE_CLASSES[size],
        className,
      )}
      aria-hidden="true"
    >
      <svg className="h-[54%] w-[54%]" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35">
        <rect x="2" y="2" width="12" height="12" rx="1.5" />
        <line x1="6" y1="2" x2="6" y2="14" />
        <line x1="8.5" y1="6" x2="11.5" y2="6" />
        <line x1="8.5" y1="9.5" x2="11.5" y2="9.5" />
      </svg>
    </span>
  );
}
