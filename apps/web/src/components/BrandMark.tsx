export function BrandMark({ className = '' }: { className?: string }) {
  return <span className={`sn-brand-mark ${className}`} aria-hidden="true">
    <svg viewBox="0 0 28 28" fill="none"><path d="m6 7 8-3 8 3v13l-8 4-8-4V7Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><path d="m6 7 8 4 8-4M14 11v13M10 5.5l8 4" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/></svg>
  </span>;
}
