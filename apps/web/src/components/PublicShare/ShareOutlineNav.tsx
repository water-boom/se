import { MouseEvent as ReactMouseEvent, useId } from 'react';
import { ChevronDown, ListTree } from 'lucide-react';
import type { ShareHeadingItem } from './shareReaderHelpers';

interface ShareOutlineLinksProps {
  headings: ShareHeadingItem[];
  activeHeadingId: string;
  onOutlineJump: (event: ReactMouseEvent<HTMLAnchorElement>, headingId: string) => void;
}

function ShareOutlineLinks({ headings, activeHeadingId, onOutlineJump }: ShareOutlineLinksProps) {
  return (
    <nav aria-label="本页标题目录" className="nt-reader-outline">
      {headings.map((heading) => (
        <a
          key={heading.id}
          href={'#' + heading.id}
          aria-current={activeHeadingId === heading.id ? 'location' : undefined}
          onClick={(e) => onOutlineJump(e, heading.id)}
          style={{ paddingLeft: 10 + (heading.level - 1) * 12 }}
        >
          <span className="line-clamp-2">{heading.text}</span>
        </a>
      ))}
    </nav>
  );
}

export interface ShareDesktopOutlineProps extends ShareOutlineLinksProps {
  readingProgress: number;
}

export function ShareDesktopOutline({
  headings,
  activeHeadingId,
  readingProgress,
  onOutlineJump,
}: ShareDesktopOutlineProps) {
  if (headings.length === 0) return null;
  return (
    <aside aria-label="本页大纲" className="nt-reader-margins print:hidden">
      <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold">
        <ListTree size={15} aria-hidden="true" className="text-accent" />
        本页目录 <span className="ml-auto text-xs font-normal tabular-nums text-ink-muted">{readingProgress}%</span>
      </div>
      <ShareOutlineLinks headings={headings} activeHeadingId={activeHeadingId} onOutlineJump={onOutlineJump} />
    </aside>
  );
}

export interface ShareMobileOutlineProps extends ShareOutlineLinksProps {
  mobileOutlineOpen: boolean;
  onToggleOpen: () => void;
}

export function ShareMobileOutline({
  headings,
  activeHeadingId,
  mobileOutlineOpen,
  onToggleOpen,
  onOutlineJump,
}: ShareMobileOutlineProps) {
  const mobileOutlineRegionId = useId();
  if (headings.length === 0) return null;
  return (
    <div className="mb-5 border-b border-line pb-2 xl:hidden print:hidden">
      <button
        type="button"
        className="flex min-h-10 w-full items-center gap-2 text-[13px] font-medium"
        aria-expanded={mobileOutlineOpen}
        aria-controls={mobileOutlineRegionId}
        onClick={onToggleOpen}
      >
        <ListTree size={16} className="text-accent" aria-hidden="true" />
        本页目录 ({headings.length})
        <ChevronDown size={16} aria-hidden="true" className={mobileOutlineOpen ? 'ml-auto rotate-180' : 'ml-auto'} />
      </button>
      <div id={mobileOutlineRegionId} hidden={!mobileOutlineOpen}>
        <ShareOutlineLinks headings={headings} activeHeadingId={activeHeadingId} onOutlineJump={onOutlineJump} />
      </div>
    </div>
  );
}
