export function BrandMark({ className = '' }: { className?: string }) {
  return (
    <span className={`sn-brand-mark ${className}`} aria-hidden="true">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35">
        <rect x="2" y="2" width="12" height="12" rx="1.5" />
        <line x1="6" y1="2" x2="6" y2="14" />
        <line x1="8.5" y1="6" x2="11.5" y2="6" />
        <line x1="8.5" y1="9.5" x2="11.5" y2="9.5" />
      </svg>
    </span>
  );
}
