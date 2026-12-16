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
  LayoutTemplate,
  Copy,
  CopyPlus,
  History,
  Printer,
} from 'lucide-react';
import { toast } from 'sonner';
import { BreadcrumbItem, LockState } from '../../services/knowledgeBaseStore';
import { CollabUser } from './CollabEditor';
import { DocEmblemIcon } from './emblems';
import { copyTextToClipboard } from '../../lib/clipboard';
import { buildWorkspacePath } from '../../services/workspaceNavigation';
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '../ui';
import { cn, formatAvatarInitials } from '../../lib/utils';

export type LockReviewPreset = 'none' | '30d' | '90d' | '180d' | 'custom';

export interface EditorHeaderProps {
  docId?: string;
  workspaceId?: string;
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
  lockReviewPreset?: LockReviewPreset;
  lockReviewDateInput?: string;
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
  onLockReviewPresetChange?: (preset: LockReviewPreset) => void;
  onLockReviewDateChange?: (dateStr: string) => void;
  onLockConfirm: (e: React.FormEvent) => void;
  onCloseLockPopover: () => void;
  onUnlock: () => void;
  canSaveAsTemplate?: boolean;
  onOpenSaveAsTemplate?: () => void;
  canDuplicate?: boolean;
  onDuplicateDoc?: () => void;
  onCopyPageLink?: () => void;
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
  docId,
  workspaceId,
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
  lockReviewPreset = 'none',
  lockReviewDateInput = '',
  onLockReasonChange,
  onLockReviewPresetChange,
  onLockReviewDateChange,
  onToggleSidebar,
  onNavigateHome,
  onSelectDoc,
  onOpenSearch,
  onToggleLockPopover,
  onLockConfirm,
  onCloseLockPopover,
  onUnlock,
  canSaveAsTemplate = false,
  onOpenSaveAsTemplate,
  canDuplicate = false,
  onDuplicateDoc,
  onCopyPageLink,
  onOpenShare,
  onToggleFavorite,
  onOpenVersions,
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
  const handleCopyPageLink = async () => {
    if (onCopyPageLink) {
      onCopyPageLink();
      return;
    }
    const targetUrl = docId
      ? `${window.location.origin}${buildWorkspacePath(workspaceId, docId)}`
      : window.location.href;
    const copied = await copyTextToClipboard(targetUrl);
    if (copied) {
      toast.success('已复制页面链接');
    } else {
      toast.error('复制失败：请检查浏览器剪贴板权限或手动复制地址栏链接');
    }
  };

  return (
    <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-line bg-[var(--nt-topbar)] px-2.5 sm:px-4 backdrop-blur-md">
      {/* Left: Sidebar Toggle (when collapsed) + Uncramped Breadcrumb Trail */}
      <div className="flex min-w-[100px] flex-1 items-center gap-1.5 sm:gap-2 text-xs">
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
                className="shrink-0"
              >
                <PanelLeftOpen size={14} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>展开侧边栏 (Ctrl+\)</TooltipContent>
          </Tooltip>
        )}

        <nav aria-label="文档面包屑导航" className="flex min-w-[100px] flex-1 items-center overflow-hidden">
          <ol className="m-0 flex min-w-0 flex-1 list-none items-center gap-1.5 p-0">
            <li className="hidden sm:flex shrink-0 items-center gap-1.5">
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
                  <li
                    key={item.id}
                    className={cn(
                      'min-w-0 items-center gap-1.5',
                      isLast ? 'flex flex-1 min-w-[100px]' : 'hidden sm:flex',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'text-ink-subtle opacity-45 shrink-0',
                        isLast && 'hidden sm:inline',
                      )}
                    >
                      /
                    </span>
                    {isLast ? (
                      <div
                        aria-current="page"
                        className="flex min-w-0 flex-1 items-center gap-1.5 font-medium text-ink"
                        title={localTitle || item.title || '无标题知识页'}
                      >
                        <DocEmblemIcon
                          icon={docEmoji || item.icon}
                          size={13}
                          className="shrink-0 text-ink-muted"
                        />
                        <span className="truncate max-w-full sm:max-w-[260px] md:max-w-[340px]">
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
              <li className="flex min-w-[100px] flex-1 items-center gap-1.5">
                <span aria-hidden="true" className="hidden sm:inline text-ink-subtle opacity-45 shrink-0">
                  /
                </span>
                <div
                  aria-current="page"
                  className="flex min-w-0 flex-1 items-center gap-1.5 font-medium text-ink"
                  title={localTitle || '无标题知识页'}
                >
                  <DocEmblemIcon icon={docEmoji} size={13} className="shrink-0 text-ink-muted" />
                  <span className="truncate max-w-full sm:max-w-md">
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
          <>
            <Tooltip>
              <TooltipTrigger asChild>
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
              </TooltipTrigger>
              <TooltipContent>切换阅读 / 编辑模式 (Ctrl+E)</TooltipContent>
            </Tooltip>

            <Button
              variant="outline"
              size="sm"
              onClick={() => onToggleViewOnlyMode(!isViewOnlyMode)}
              aria-label={isViewOnlyMode ? '进入编辑模式' : '切换只读模式'}
              className="sm:hidden h-7 gap-1 px-2 text-[11px]"
            >
              {isViewOnlyMode ? <Pencil size={11} /> : <Eye size={11} />}
              <span>{isViewOnlyMode ? '编辑' : '阅读'}</span>
            </Button>
          </>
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
                  aria-label="已定稿"
                  className="mr-0.5 sm:mr-1 h-7 border-accent-border bg-accent-soft px-2 sm:px-2.5 text-accent hover:bg-accent hover:text-white"
                >
                  <Lock size={11.5} />
                  <span className="hidden sm:inline">已定稿</span>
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

              <PopoverContent align="end" className="w-72 p-3">
                <form onSubmit={onLockConfirm} className="space-y-3">
                  <div className="text-xs font-semibold text-ink">冻结文稿为定稿只读</div>
                  <p className="text-[11px] leading-relaxed text-ink-muted">
                    定稿锁定后所有成员与协同网关将暂停写入，直至授权人解锁。
                  </p>
                  <input className="nt-input w-full" aria-label="定稿备注" placeholder="填写定稿备注（可选）"
                    value={lockReasonInput ?? ''} maxLength={200} onChange={(event) => onLockReasonChange?.(event.target.value)} />
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-ink-muted">设置复审到期日</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'none', label: '不设' },
                          { id: '30d', label: '30天后' },
                          { id: '90d', label: '90天后' },
                          { id: '180d', label: '180天后' },
                          { id: 'custom', label: '自定义日期' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={lockReviewPreset === opt.id}
                          onClick={() => onLockReviewPresetChange?.(opt.id)}
                          className={cn(
                            'rounded border px-2 py-1 text-[11px] transition-colors',
                            opt.id === 'custom' && 'col-span-2',
                            lockReviewPreset === opt.id
                              ? 'border-accent-border bg-accent-soft font-medium text-accent'
                              : 'border-line bg-surface text-ink-muted hover:text-ink',
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {lockReviewPreset === 'custom' && (
                      <input
                        type="date"
                        aria-label="自定义复审到期日"
                        value={lockReviewDateInput}
                        onChange={(event) => onLockReviewDateChange?.(event.target.value)}
                        className="nt-input h-8 w-full px-2 text-xs"
                      />
                    )}
                  </div>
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
          <DropdownMenuContent align="end" className="w-56">
            {canSwitchReadMode && onToggleViewOnlyMode && (
              <DropdownMenuItem
                onSelect={() => onToggleViewOnlyMode(!isViewOnlyMode)}
                className="sm:hidden"
              >
                {isViewOnlyMode ? (
                  <Pencil size={13} className="text-ink-muted" />
                ) : (
                  <Eye size={13} className="text-ink-muted" />
                )}
                <span>{isViewOnlyMode ? '进入编辑模式' : '切换为阅读模式'}</span>
              </DropdownMenuItem>
            )}

            {!isLocked && canViewHistory && (
              <DropdownMenuItem
                onSelect={() => onToggleLockPopover()}
                className="md:hidden"
              >
                <Lock size={13} className="text-ink-muted" />
                <span>定稿治理锁定</span>
              </DropdownMenuItem>
            )}

            {onToggleFavorite && (
              <DropdownMenuItem onSelect={onToggleFavorite}>
                <Star
                  size={13}
                  className={isFavorite ? 'text-accent fill-accent' : 'text-ink-muted'}
                />
                <span>{isFavorite ? '取消星标收藏' : '加入星标收藏'}</span>
              </DropdownMenuItem>
            )}

            <DropdownMenuItem onSelect={() => void handleCopyPageLink()}>
              <Copy size={13} className="text-ink-muted" />
              <span>复制页面链接</span>
            </DropdownMenuItem>

            {canDuplicate && onDuplicateDoc && (
              <DropdownMenuItem onSelect={onDuplicateDoc}>
                <CopyPlus size={13} className="text-ink-muted" />
                <span>复制为新页面</span>
              </DropdownMenuItem>
            )}

            {!isEditorReadOnly && (
              <DropdownMenuItem onSelect={onToggleFormattingBar}>
                <Pilcrow size={13} className="text-ink-muted" />
                <span>{showFormattingBar ? '隐藏顶部格式栏' : '显示顶部格式栏'}</span>
              </DropdownMenuItem>
            )}

            {canSaveAsTemplate && onOpenSaveAsTemplate && (
              <DropdownMenuItem onSelect={onOpenSaveAsTemplate}>
                <LayoutTemplate size={13} className="text-ink-muted" />
                <span>存为空间模板</span>
              </DropdownMenuItem>
            )}

            <DropdownMenuSeparator />
            <DropdownMenuLabel>导出与打印</DropdownMenuLabel>
            {(
              [
                { fmt: 'markdown', label: '导出 Markdown', ext: '.md' },
                { fmt: 'html', label: '导出 HTML', ext: '.html' },
                { fmt: 'pdf', label: '导出 PDF', ext: '.pdf' },
                { fmt: 'docx', label: '导出 Word', ext: '.docx' },
              ] as const
            ).map((item) => (
              <DropdownMenuItem
                key={item.fmt}
                onSelect={() => onExport?.(item.fmt)}
                className="justify-between"
              >
                <span className="flex items-center gap-2">
                  <Download size={13} className="text-ink-muted" />
                  <span>{item.label}</span>
                </span>
                <span className="font-mono-tabular text-[10.5px] text-ink-subtle">
                  {item.ext}
                </span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={() => window.print()}>
              <Printer size={13} className="text-ink-muted" />
              <span>打印视图</span>
            </DropdownMenuItem>

            {!isEditorReadOnly && (
              <DropdownMenuItem onSelect={onTriggerImportMarkdown}>
                <Upload size={13} className="text-ink-muted" />
                <span>导入 Markdown (.md)</span>
              </DropdownMenuItem>
            )}

            {(canViewHistory || onOpenAttachments) && <DropdownMenuSeparator />}

            {canViewHistory && onOpenVersions && (
              <DropdownMenuItem onSelect={onOpenVersions}>
                <History size={13} className="text-ink-muted" />
                <span>历史快照与对比</span>
              </DropdownMenuItem>
            )}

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
