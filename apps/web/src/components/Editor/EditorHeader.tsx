import React from 'react';
import {
  Lock,
  Unlock,
  Download,
  Star,
  PanelLeftOpen,
  PanelRight,
  MoreHorizontal,
  Clock,
  Paperclip,
  Upload,
  Maximize2,
  Minimize2,
  Sun,
  Moon,
  Pilcrow,
  Focus,
  Search,
  Eye,
  Pencil,
} from 'lucide-react';
import { BreadcrumbItem, LockState } from '../../services/knowledgeBaseStore';
import { CollabUser } from './CollabEditor';
import { DocEmblemIcon } from './emblems';
import {
  Button,
  Separator,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  Popover,
  PopoverTrigger,
  PopoverContent,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from '../ui';
import { cn, formatAvatarInitials } from '../../lib/utils';

export interface EditorHeaderProps {
  docEmoji: string;
  localTitle: string;
  workspaceName: string;
  breadcrumbs: BreadcrumbItem[];
  isSidebarOpen: boolean;
  isFocusMode: boolean;
  isFullWidth: boolean;
  showFormattingBar: boolean;
  isOutlineOpen: boolean;
  resolvedTheme: 'light' | 'dark';
  isConnected: boolean;
  isSynced: boolean;
  isSaving: boolean;
  saveFailed: boolean;
  hasProviderOrToken: boolean;
  activeUsers: CollabUser[];
  isLocked: boolean;
  lockState: LockState;
  canUnlock: boolean;
  canViewHistory: boolean;
  isEditorReadOnly: boolean;
  canSwitchReadMode?: boolean;
  isViewOnlyMode?: boolean;
  onToggleViewOnlyMode?: (readOnly: boolean) => void;
  isFavorite: boolean;
  commentCount?: number;
  lockPopoverOpen: boolean;
  lockReasonInput?: string;
  exportMenuOpen?: boolean;
  moreMenuOpen?: boolean;
  lockPopoverRef?: React.RefObject<HTMLDivElement>;
  exportMenuRef?: React.RefObject<HTMLDivElement>;
  moreMenuRef?: React.RefObject<HTMLDivElement>;
  onToggleSidebar?: () => void;
  onNavigateHome?: () => void;
  onSelectDoc?: (docId: string) => void;
  onOpenSearch?: () => void;
  onToggleLockPopover: (e?: React.MouseEvent) => void;
  onLockReasonChange?: (val: string) => void;
  onLockConfirm: (e: React.FormEvent) => void;
  onCloseLockPopover: () => void;
  onUnlock: () => void;
  onOpenShare?: () => void;
  onToggleFavorite?: () => void;
  onOpenComments?: () => void;
  onOpenVersions?: () => void;
  onToggleFormattingBar: () => void;
  onToggleFullWidth: () => void;
  onToggleFocusMode?: () => void;
  onToggleTheme: () => void;
  onToggleOutline: () => void;
  onToggleExportMenu?: (e: React.MouseEvent) => void;
  onExport?: (format: 'markdown' | 'html' | 'pdf' | 'docx') => void;
  onCloseExportMenu?: () => void;
  onToggleMoreMenu?: (e: React.MouseEvent) => void;
  onOpenAudit?: () => void;
  onOpenAttachments?: () => void;
  onTriggerImportMarkdown: () => void;
  onCloseMoreMenu?: () => void;
}

export const EditorHeader: React.FC<EditorHeaderProps> = ({
  docEmoji,
  localTitle,
  workspaceName,
  breadcrumbs,
  isSidebarOpen,
  isFocusMode,
  isFullWidth,
  showFormattingBar,
  isOutlineOpen,
  resolvedTheme,
  isConnected,
  isSynced,
  isSaving,
  saveFailed,
  hasProviderOrToken,
  activeUsers,
  isLocked,
  lockState,
  canUnlock,
  canViewHistory,
  isEditorReadOnly,
  canSwitchReadMode = false,
  isViewOnlyMode = false,
  onToggleViewOnlyMode,
  isFavorite,
  lockPopoverOpen,
  lockReasonInput,
  onLockReasonChange,
  onToggleSidebar,
  onNavigateHome,
  onSelectDoc,
  onOpenSearch,
  onToggleLockPopover,
  onLockConfirm,
  onCloseLockPopover,
  onUnlock,
  onOpenShare,
  onToggleFavorite,
  onToggleFormattingBar,
  onToggleFullWidth,
  onToggleFocusMode,
  onToggleTheme,
  onToggleOutline,
  onExport,
  onOpenAudit,
  onOpenAttachments,
  onTriggerImportMarkdown,
}) => {
  return (
    <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line bg-[var(--nt-topbar)] px-3 sm:px-4 backdrop-blur-md">
      {/* Left: Sidebar Toggle (when collapsed) + Uncramped Breadcrumb Trail */}
      <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
        {!isSidebarOpen && !isFocusMode && onToggleSidebar && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={onToggleSidebar}
                aria-expanded={isSidebarOpen}
                aria-controls="noter-left-sidebar"
                aria-label="展开侧边栏"
              >
                <PanelLeftOpen size={14} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>展开侧边栏 (Ctrl+\)</TooltipContent>
          </Tooltip>
        )}

        <nav aria-label="文档面包屑导航" className="flex min-w-0 flex-1 items-center overflow-hidden">
          <ol className="m-0 flex min-w-0 list-none items-center gap-1.5 p-0">
            <li className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={onNavigateHome}
                className="max-w-[140px] truncate text-ink-subtle transition-colors hover:text-ink"
                title={`返回 ${workspaceName} 概览`}
              >
                {workspaceName}
              </button>
            </li>
            {breadcrumbs.length > 0 ? (
              breadcrumbs.map((item, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <li key={item.id} className="flex min-w-0 items-center gap-1.5">
                    <span aria-hidden="true" className="text-ink-subtle opacity-45 shrink-0">
                      /
                    </span>
                    {isLast ? (
                      <div
                        aria-current="page"
                        className="flex min-w-0 items-center gap-1.5 font-medium text-ink"
                      >
                        <DocEmblemIcon
                          icon={docEmoji || item.icon}
                          size={13}
                          className="shrink-0 text-ink-muted"
                        />
                        <span className="truncate max-w-[180px] sm:max-w-[260px] md:max-w-[340px]">
                          {localTitle || item.title || '无标题知识页'}
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectDoc?.(item.id)}
                        className="flex min-w-0 items-center gap-1 truncate text-ink-subtle transition-colors hover:text-ink max-w-[120px] sm:max-w-[180px]"
                        title={`跳转到 ${item.title}`}
                      >
                        <span className="truncate">{item.title}</span>
                      </button>
                    )}
                  </li>
                );
              })
            ) : (
              <li className="flex min-w-0 items-center gap-1.5">
                <span aria-hidden="true" className="text-ink-subtle opacity-45 shrink-0">
                  /
                </span>
                <div
                  aria-current="page"
                  className="flex min-w-0 items-center gap-1.5 font-medium text-ink"
                >
                  <DocEmblemIcon icon={docEmoji} size={13} className="shrink-0 text-ink-muted" />
                  <span className="truncate max-w-xs sm:max-w-md">
                    {localTitle || '无标题知识页'}
                  </span>
                </div>
              </li>
            )}
          </ol>
        </nav>
      </div>

      {/* Right: Collaborators, Sync Whisper, Governance Lock, Share Pill & Grouped Controls */}
      <div className="flex shrink-0 select-none items-center gap-1 text-xs">
        {!isSidebarOpen && onOpenSearch && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={onOpenSearch}
                aria-label="全局检索"
              >
                <Search size={14} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>全局检索 (Ctrl+K)</TooltipContent>
          </Tooltip>
        )}

        {activeUsers.length > 0 && (
          <div className="mr-1.5 hidden xl:flex items-center -space-x-1.5">
            {activeUsers.slice(0, 3).map((user, idx) => (
              <Tooltip key={idx}>
                <TooltipTrigger asChild>
                  <span className="inline-flex h-6 w-6 items-center justify-center overflow-hidden whitespace-nowrap rounded-full border-[1.5px] border-canvas bg-subtle font-mono-tabular text-[10px] font-semibold leading-none text-ink-muted transition-transform hover:-translate-y-0.5 hover:z-10">
                    {formatAvatarInitials(user.name, '协')}
                  </span>
                </TooltipTrigger>
                <TooltipContent>{user.name} · 在线协同中</TooltipContent>
              </Tooltip>
            ))}
            {activeUsers.length > 3 && (
              <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full border-[1.5px] border-canvas bg-subtle font-mono-tabular text-[9px] font-semibold text-ink-muted">
                +{activeUsers.length - 3}
              </span>
            )}
          </div>
        )}

        {/* Quiet Sync Whisper */}
        <div className="hidden sm:flex items-center gap-1.5 whitespace-nowrap px-2 text-[11.5px] text-ink-subtle">
          <span
            className={cn(
              'h-1.5 w-1.5 shrink-0 rounded-full',
              saveFailed
                ? 'bg-accent'
                : isConnected && isSynced
                  ? 'bg-status-ready'
                  : 'bg-ink-subtle',
            )}
          />
          <span>
            {saveFailed
              ? '保存异常'
              : isSynced && isConnected
                ? isSaving
                  ? '保存中'
                  : isEditorReadOnly
                    ? '只读'
                    : '已同步'
                : !hasProviderOrToken
                  ? '本地文稿'
                  : isConnected
                    ? '连接中'
                    : '重连中'}
          </span>
        </div>

        {/* Reader / Editor Mode Toggle for writable collaborators */}
        {canSwitchReadMode && onToggleViewOnlyMode && (
          <div
            role="group"
            aria-label="文档读写模式"
            className="hidden sm:inline-flex items-center rounded-md border border-line bg-subtle p-0.5"
          >
            <button
              type="button"
              aria-pressed={isViewOnlyMode}
              onClick={() => onToggleViewOnlyMode(true)}
              className={cn(
                'inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-medium transition-colors',
                isViewOnlyMode
                  ? 'bg-surface text-ink shadow-ambient'
                  : 'text-ink-muted hover:text-ink',
              )}
            >
              <Eye size={11} />
              <span>阅读</span>
            </button>
            <button
              type="button"
              aria-pressed={!isViewOnlyMode}
              onClick={() => onToggleViewOnlyMode(false)}
              className={cn(
                'inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-medium transition-colors',
                !isViewOnlyMode
                  ? 'bg-surface text-ink shadow-ambient'
                  : 'text-ink-muted hover:text-ink',
              )}
            >
              <Pencil size={11} />
              <span>编辑</span>
            </button>
          </div>
        )}

        {/* Governance Lock Action (Explicit, non-buried) */}
        {isLocked ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex" tabIndex={canUnlock ? undefined : 0}>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => canUnlock && onUnlock()}
                  disabled={!canUnlock}
                  className="mr-1 h-7 border-accent-border bg-accent-soft text-accent hover:bg-accent hover:text-white"
                >
                  <Lock size={11.5} />
                  <span>已定稿</span>
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {canUnlock
                ? '点击解除定稿锁定'
                : `已由 ${lockState.lockedByName || '管理员'} 定稿锁定`}
            </TooltipContent>
          </Tooltip>
        ) : (
          canViewHistory && (
            <Popover
              open={lockPopoverOpen}
              onOpenChange={(open) => {
                if (open && !lockPopoverOpen) onToggleLockPopover();
                if (!open && lockPopoverOpen) onCloseLockPopover();
              }}
            >
              <Tooltip>
                <TooltipTrigger asChild>
                  <PopoverTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="hidden md:inline-flex h-7 px-2 text-ink-muted"
                      aria-label="定稿锁定"
                    >
                      <Unlock size={12.5} />
                      <span>定稿</span>
                    </Button>
                  </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent>定稿治理锁定（冻结文稿为全员只读）</TooltipContent>
              </Tooltip>

              <PopoverContent align="end" className="w-60 p-3">
                <form onSubmit={onLockConfirm} className="space-y-3">
                  <div className="text-xs font-semibold text-ink">冻结文稿为定稿只读</div>
                  <p className="text-[11px] leading-relaxed text-ink-muted">
                    定稿锁定后所有成员与协同网关将暂停写入，直至授权人解锁。
                  </p>
                  <input className="nt-input w-full" aria-label="定稿备注" placeholder="填写定稿备注（可选）"
                    value={lockReasonInput ?? ''} maxLength={200} onChange={(event) => onLockReasonChange?.(event.target.value)} />
                  <div className="flex justify-end gap-1.5">
                    <Button type="button" variant="ghost" size="sm" onClick={onCloseLockPopover}>
                      取消
                    </Button>
                    <Button type="submit" variant="accent" size="sm">
                      确认定稿
                    </Button>
                  </div>
                </form>
              </PopoverContent>
            </Popover>
          )
        )}

        {onOpenAttachments && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                onClick={onOpenAttachments}
                className="hidden lg:inline-flex h-7 gap-1 px-2 text-ink-muted"
                aria-label="文档附件资产"
              >
                <Paperclip size={12.5} />
                <span>附件</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>查看与下载当前文档附件</TooltipContent>
          </Tooltip>
        )}

        {/* Primary Share Action */}
        {canViewHistory && (
          <Button
            variant="default"
            size="sm"
            onClick={onOpenShare}
            className="mr-1 h-7 px-3 font-medium"
            title="分享与访问权限"
          >
            分享
          </Button>
        )}

        <Separator orientation="vertical" className="mx-0.5 h-3.5" />

        {/* Layout & Inspector Utility Group (Comments & History unified in Right Inspector) */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggleFullWidth}
              aria-pressed={isFullWidth}
              className={cn(
                'hidden sm:inline-flex',
                isFullWidth && 'border border-accent-border bg-accent-soft text-accent',
              )}
              aria-label={isFullWidth ? '切换为标准阅读宽度' : '切换为宽幅阅读'}
            >
              {isFullWidth ? <Minimize2 size={14} strokeWidth={1.5} /> : <Maximize2 size={14} strokeWidth={1.5} />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{isFullWidth ? '标准阅读宽度 (720px)' : '宽幅阅读模式 (1040px)'}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggleTheme}
              aria-label={resolvedTheme === 'dark' ? '切换浅色外观' : '切换深色外观'}
            >
              {resolvedTheme === 'dark' ? <Sun size={14} strokeWidth={1.5} /> : <Moon size={14} strokeWidth={1.5} />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{resolvedTheme === 'dark' ? '切换宣纸浅色' : '切换墨玉深色'}</TooltipContent>
        </Tooltip>

        {onToggleFocusMode && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={onToggleFocusMode}
                aria-pressed={isFocusMode}
                className={cn(
                  'hidden sm:inline-flex',
                  isFocusMode && 'border border-accent-border bg-accent-soft text-accent',
                )}
                aria-label={isFocusMode ? '退出专注写作' : '专注阅读与写作'}
              >
                <Focus size={14} strokeWidth={1.5} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{isFocusMode ? '退出专注写作 (Ctrl+.)' : '专注写作模式 (Ctrl+.)'}</TooltipContent>
          </Tooltip>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggleOutline}
              aria-pressed={isOutlineOpen}
              className={cn(
                isOutlineOpen && 'bg-active text-ink hover:bg-active',
              )}
              aria-label="上下文检查器"
            >
              <PanelRight size={14} strokeWidth={1.5} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{isOutlineOpen ? '收起右侧检查器 (大纲/批注/信息)' : '展开右侧检查器'}</TooltipContent>
        </Tooltip>

        {/* Overflow Actions Menu via Radix DropdownMenu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="更多文稿操作">
              <MoreHorizontal size={14} strokeWidth={1.5} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {onToggleFavorite && (
              <DropdownMenuItem onSelect={onToggleFavorite}>
                <Star
                  size={13}
                  className={isFavorite ? 'text-accent fill-accent' : 'text-ink-muted'}
                />
                <span>{isFavorite ? '取消星标收藏' : '加入星标收藏'}</span>
              </DropdownMenuItem>
            )}

            {!isEditorReadOnly && (
              <DropdownMenuItem onSelect={onToggleFormattingBar}>
                <Pilcrow size={13} className="text-ink-muted" />
                <span>{showFormattingBar ? '隐藏顶部格式栏' : '显示顶部格式栏'}</span>
              </DropdownMenuItem>
            )}

            <DropdownMenuSeparator />

            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Download size={13} className="text-ink-muted" />
                <span>导出文稿副本</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem onSelect={() => window.print()}>打印文档</DropdownMenuItem>
                {(['markdown', 'html', 'pdf', 'docx'] as const).map((fmt) => (
                  <DropdownMenuItem
                    key={fmt}
                    onSelect={() => onExport?.(fmt)}
                    className="justify-between"
                  >
                    <span>
                      {fmt === 'markdown'
                        ? 'Markdown'
                        : fmt === 'html'
                          ? 'HTML 网页'
                          : fmt === 'pdf'
                            ? 'PDF 印本'
                            : 'Word 文档'}
                    </span>
                    <span className="font-mono-tabular text-[10.5px] text-ink-subtle">
                      .{fmt === 'markdown' ? 'md' : fmt}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            {!isEditorReadOnly && (
              <DropdownMenuItem onSelect={onTriggerImportMarkdown}>
                <Upload size={13} className="text-ink-muted" />
                <span>导入 Markdown (.md)</span>
              </DropdownMenuItem>
            )}

            {(canViewHistory || onOpenAttachments) && <DropdownMenuSeparator />}

            {canViewHistory && onOpenAudit && (
              <DropdownMenuItem onSelect={onOpenAudit}>
                <Clock size={13} className="text-ink-muted" />
                <span>修改记录与审计</span>
              </DropdownMenuItem>
            )}

            {onOpenAttachments && (
              <DropdownMenuItem onSelect={onOpenAttachments}>
                <Paperclip size={13} className="text-ink-muted" />
                <span>文档附件资产</span>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
};
