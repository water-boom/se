import { LoaderCircle, PanelLeftOpen } from 'lucide-react';
import type { ReactNode } from 'react';
import { BrandMark } from '../BrandMark';
import { Button } from '../ui';

interface AppStatusProps {
  context: string;
  title: string;
  description: string;
  loading?: boolean;
  actions?: ReactNode;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
}

export function AppStatus({
  context,
  title,
  description,
  loading = false,
  actions,
  onToggleSidebar,
  isSidebarOpen = false,
}: AppStatusProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-canvas text-ink">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4 sm:px-6">
        {onToggleSidebar && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={isSidebarOpen ? '收起侧边栏' : '展开侧边栏'}
            aria-expanded={isSidebarOpen}
            aria-controls="noter-left-sidebar"
            onClick={onToggleSidebar}
          >
            <PanelLeftOpen size={16} aria-hidden="true" />
          </Button>
        )}
        <BrandMark />
        <span className="text-[13px] font-semibold">Noter</span>
        <span className="ml-1 border-l border-line pl-3 text-xs text-ink-muted">{context}</span>
      </div>
      <div className="grid flex-1 place-items-center overflow-y-auto px-5 py-8">
        <div className="w-full max-w-[360px]">
          <div role={loading ? 'status' : 'alert'} className="border-l-2 border-accent pl-4">
            {loading && <LoaderCircle size={17} aria-hidden="true" className="mb-3 text-accent motion-safe:animate-spin" />}
            <h1 className="text-[21px] font-semibold leading-snug tracking-tight">{title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">{description}</p>
          </div>
          {actions && <div className="mt-5 flex flex-wrap items-center gap-2 pl-[18px]">{actions}</div>}
        </div>
      </div>
    </div>
  );
}
