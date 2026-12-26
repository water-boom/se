import { buildAppPath } from '../../services/workspaceNavigation';
import { RefObject } from 'react';
import { Menu, MessageSquare } from 'lucide-react';
import type { DocumentDetailResponse, PublicShareMetadata } from '@syncnote/shared';
import { BrandMark } from '../BrandMark';
import { Button } from '../ui';
import { ShareExport } from './ShareFiles';

export interface ShareHeaderProps {
  accountName?: string;
  member?: { href: string; edit: boolean };
  onLogin: () => void;
  token: string;
  metadata: PublicShareMetadata | null;
  doc: DocumentDetailResponse | null;
  hasDirectoryTree: boolean;
  effectiveIncludeChildren: boolean;
  canDiscuss: boolean;
  canExport: boolean;
  mobileNavOpen: boolean;
  readingProgress: number;
  menuTriggerRef: RefObject<HTMLButtonElement>;
  onOpenMobileNav: () => void;
}

export function ShareHeader({
  accountName, member, onLogin,
  token,
  metadata,
  doc,
  hasDirectoryTree,
  effectiveIncludeChildren,
  canDiscuss,
  canExport,
  mobileNavOpen,
  readingProgress,
  menuTriggerRef,
  onOpenMobileNav,
}: ShareHeaderProps) {
  return (
    <header aria-label="公开知识库导航" className="sticky top-0 z-30 border-b border-line bg-canvas print:hidden">
      <div className="mx-auto flex min-h-[calc(var(--nt-reader-header-height,53px)-1px)] max-w-[1420px] items-center gap-1 px-2 sm:gap-2 sm:px-6">
        {hasDirectoryTree && doc && (
          <Button
            ref={menuTriggerRef}
            variant="ghost"
            size="icon"
            aria-label="打开章节目录"
            className="h-11 w-11 shrink-0 lg:hidden"
            aria-expanded={mobileNavOpen}
            onClick={onOpenMobileNav}
          >
            <Menu size={18} aria-hidden="true" />
          </Button>
        )}
        <div className="flex min-w-0 flex-1 items-center gap-2 text-[13px] sm:gap-2.5">
          <BrandMark className="hidden h-7 w-7 shrink-0 min-[470px]:block" />
          <span className="hidden text-base font-semibold tracking-tight sm:inline">Noter</span>
          <span className="hidden h-4 border-l border-line-strong sm:block" />
          <span className="truncate font-medium text-ink-muted" title={metadata?.title}>
            {metadata?.title || (effectiveIncludeChildren ? '共享目录' : '共享文档')}
          </span>
        </div>
        {doc && canDiscuss && (
          <a
            href="#share-discussion" aria-label="讨论"
            className="inline-flex h-10 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-accent hover:bg-accent-soft sm:h-8"
          >
            <MessageSquare size={17} aria-hidden="true" /><span className="hidden min-[470px]:inline">讨论</span>
          </a>
        )}
        {doc && canExport && <ShareExport key={doc.id} token={token} docId={doc.id} title={doc.title} />}
        {accountName ? (
          <>
            <a className="nt-focus inline-flex shrink-0 items-center rounded-md px-2 py-2 text-xs text-accent hover:bg-accent-soft"
              href={buildAppPath()} title={accountName + ' · 进入工作台'}>工作台</a>
            {member && (
              <a className="nt-focus inline-flex shrink-0 items-center rounded-md bg-accent-btn px-3 py-2 text-xs font-medium text-white"
                href={member.href}>{member.edit ? '进入编辑' : '打开原文'}</a>
            )}
          </>
        ) : (
          <Button size="sm" className="shrink-0" onClick={onLogin}>登录 / 注册</Button>
        )}
      </div>
      {doc && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px]">
          <div className="h-full bg-accent transition-[width] duration-150" style={{ width: readingProgress + '%' }} />
        </div>
      )}
    </header>
  );
}
