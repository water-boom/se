import React from 'react';
import { CheckboxItem as MenuCheckboxItem, ItemIndicator as MenuItemIndicator } from '@radix-ui/react-dropdown-menu';
import {
  Lock,
  Unlock,
  Download,
  Star,
  PanelLeftOpen,
  PanelRight,
  MessageSquare,
  Share2,
  ChevronRight,
  Check,
  ListTree,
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
import { copyTextToClipboard } from '../../lib/clipboard';
import { buildWorkspacePath } from '../../services/workspaceNavigation';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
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
  commentsOpen?: boolean;
  readFirstEnabled?: boolean;
  onReadFirstPreferenceChange?: (enabled: boolean) => void;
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
  onDiscussSelection?: () => void;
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
  canUnlock,
  canViewHistory,
  isEditorReadOnly,
  canSwitchReadMode = false,
  isViewOnlyMode = false,
  onToggleViewOnlyMode,
  isFavorite,
  commentCount,
  commentsOpen = false,
  readFirstEnabled,
  onReadFirstPreferenceChange,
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
  onOpenComments,
  onDiscussSelection,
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
  const moreButtonRef = React.useRef<HTMLButtonElement>(null);
  const documentTitle = localTitle || breadcrumbs[breadcrumbs.length - 1]?.title || '无标题知识页';
  const ancestorPages = breadcrumbs.slice(0, -1);
  const syncLabel = saveFailed ? '保存异常' : !hasProviderOrToken ? '本地文稿' : !isConnected ? '重新连接中' : !isSynced ? '同步中' : isSaving ? '保存中' : '已同步';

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
    <header className="noter-docbar">
      <div className="noter-docbar-start">
        {!isSidebarOpen && !isFocusMode && onToggleSidebar && (
          <Button variant="ghost" size="icon" onClick={onToggleSidebar}
            aria-expanded={isSidebarOpen} aria-controls="noter-left-sidebar" aria-label="展开侧边栏"
            title="展开侧边栏" className="noter-docbar-control">
            <PanelLeftOpen size={17} aria-hidden="true" />
          </Button>
        )}
        <nav aria-label="文档面包屑导航" className="noter-docbar-path">
          <ol>
            {onNavigateHome && (
              <li className="noter-docbar-ancestor">
                <button type="button" onClick={onNavigateHome} title={`返回 ${workspaceName} 门户`}>
                  {workspaceName}
                </button>
              </li>
            )}
            {onSelectDoc && ancestorPages.length > 0 && (
              <li className="noter-docbar-ancestor">
                <ChevronRight size={12} aria-hidden="true" />
                <button type="button" onClick={() => onSelectDoc(ancestorPages[ancestorPages.length - 1].id)}
                  title={ancestorPages[ancestorPages.length - 1].title}>
                  {ancestorPages[ancestorPages.length - 1].title}
                </button>
              </li>
            )}
            <li aria-current="page" className="noter-docbar-current" title={documentTitle}>
              <ChevronRight size={12} aria-hidden="true" className="noter-docbar-path-arrow" />
              <span className="truncate">{documentTitle}</span>
            </li>
          </ol>
        </nav>
      </div>

      <div className="noter-docbar-actions">
        {!isSidebarOpen && onOpenSearch && (
          <Button variant="ghost" size="icon" onClick={onOpenSearch}
            aria-label="全局检索" title="全局检索 (Ctrl+K)" className="noter-docbar-control noter-docbar-extra">
            <Search size={16} aria-hidden="true" />
          </Button>
        )}
        {activeUsers.length > 0 && (
          <div className="noter-docbar-people" aria-label="当前在线协作者">
            {activeUsers.slice(0, 3).map((user, index) => (
              <span key={user.id || `${user.name}-${index}`} title={`${user.name} · 在线协同`}>
                {formatAvatarInitials(user.name, '协')}
              </span>
            ))}
            {activeUsers.length > 3 && <span title={`另有 ${activeUsers.length - 3} 位协作者`}>+{activeUsers.length - 3}</span>}
          </div>
        )}
        <div className="noter-docbar-sync" role="status" title={syncLabel}>
          <span aria-hidden="true" className={cn('noter-docbar-led',
            saveFailed ? 'bg-status-wip' : isConnected && isSynced && !isSaving ? 'bg-status-ready' : 'bg-ink-subtle')} />
          <span className="noter-docbar-sync-label">{syncLabel}</span>
        </div>

        {canSwitchReadMode && onToggleViewOnlyMode && (
          <div role="group" aria-label="文档读写模式">
            <Button type="button" variant={isViewOnlyMode ? 'outline' : 'subtle'} size="sm"
              onClick={() => onToggleViewOnlyMode(!isViewOnlyMode)}
              aria-label={isViewOnlyMode ? '进入编辑模式' : '切换只读模式'}
              title="切换阅读 / 编辑模式 (Ctrl+E)" className="noter-docbar-control">
              {isViewOnlyMode ? <Pencil size={15} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
              <span className="noter-docbar-label">{isViewOnlyMode ? '编辑' : '阅读'}</span>
            </Button>
          </div>
        )}
        {onOpenComments && (
          <Button type="button" variant="ghost" size="sm" onClick={onOpenComments}
            className="noter-docbar-control noter-discussion-trigger"
            aria-label="本页讨论" aria-expanded={commentsOpen}
            aria-controls={commentsOpen ? 'noter-doc-context' : undefined}
            title={commentCount ? `本页讨论 · ${commentCount} 条待处理` : '本页讨论'}>
            <MessageSquare size={16} aria-hidden="true" />
            <span className="noter-docbar-label">讨论</span>
            {Boolean(commentCount) && (
              <span className="noter-docbar-count" aria-hidden="true">{commentCount! > 99 ? '99+' : commentCount}</span>
            )}
          </Button>
        )}
        {onOpenAttachments && (
          <Button type="button" variant="ghost" size="sm" onClick={onOpenAttachments}
            aria-label="文档附件资产" className="noter-docbar-control noter-docbar-extra" title="查看与下载附件">
            <Paperclip size={15} aria-hidden="true" />
          </Button>
        )}
        {canViewHistory && onOpenShare && (
          <Button type="button" variant="accent" size="sm" onClick={onOpenShare} aria-label="分享"
            className="noter-docbar-control noter-docbar-share" title="分享与访问权限">
            <Share2 size={15} aria-hidden="true" />
            <span className="noter-docbar-label">分享</span>
          </Button>
        )}
        <Button type="button" variant="ghost" size="icon" onClick={onToggleOutline} aria-label="上下文检查器"
          aria-expanded={isOutlineOpen} className="noter-docbar-control noter-docbar-extra"
          title="本页大纲与信息">
          <PanelRight size={16} aria-hidden="true" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button ref={moreButtonRef} variant="ghost" size="icon" aria-label="更多文稿操作" className="noter-docbar-control">
              <MoreHorizontal size={19} aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60 max-w-[calc(100vw-1.25rem)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto" data-noter-document-menu>
            <DropdownMenuLabel>本页查看</DropdownMenuLabel>
            <DropdownMenuItem onSelect={onToggleOutline}>
              <ListTree size={15} aria-hidden="true" /><span>本页大纲与信息</span>
            </DropdownMenuItem>
            {onOpenSearch && (
              <DropdownMenuItem onSelect={onOpenSearch}>
                <Search size={15} aria-hidden="true" /><span>全局检索</span>
              </DropdownMenuItem>
            )}
            {onNavigateHome && <DropdownMenuItem onSelect={onNavigateHome}>返回空间门户</DropdownMenuItem>}
            {onSelectDoc && ancestorPages.map((page) => (
              <DropdownMenuItem key={page.id} onSelect={() => onSelectDoc(page.id)}>
                <ChevronRight size={14} aria-hidden="true" /><span className="truncate">{page.title}</span>
              </DropdownMenuItem>
            ))}
            {onReadFirstPreferenceChange && (
              <MenuCheckboxItem checked={readFirstEnabled} className="noter-docbar-menu-check"
                onCheckedChange={onReadFirstPreferenceChange} onSelect={(event) => event.preventDefault()}>
                <span className="noter-docbar-menu-indicator"><MenuItemIndicator><Check size={14} /></MenuItemIndicator></span>
                以阅读模式打开文档
              </MenuCheckboxItem>
            )}
            <DropdownMenuItem onSelect={onToggleFullWidth}>
              {isFullWidth ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
              <span>{isFullWidth ? '恢复标准阅读宽度' : '切换宽幅阅读'}</span>
            </DropdownMenuItem>
            {onToggleFocusMode && (
              <DropdownMenuItem onSelect={onToggleFocusMode}>
                <Focus size={15} aria-hidden="true" /><span>{isFocusMode ? '退出专注模式' : '打开专注模式'}</span>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={onToggleTheme}>
              {resolvedTheme === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
              <span>{resolvedTheme === 'dark' ? '使用浅色外观' : '使用深色外观'}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>知识维护</DropdownMenuLabel>
            {onDiscussSelection && (
              <DropdownMenuItem onSelect={onDiscussSelection}>
                <MessageSquare size={15} aria-hidden="true" /><span>批注所选文字</span>
              </DropdownMenuItem>
            )}
            {!isLocked && canViewHistory && (
              <DropdownMenuItem onSelect={() => onToggleLockPopover()}>
                <Lock size={15} aria-hidden="true" /><span>定稿锁定</span>
              </DropdownMenuItem>
            )}
            {isLocked && canUnlock && (
              <DropdownMenuItem onSelect={onUnlock}>
                <Unlock size={15} aria-hidden="true" /><span>解除定稿锁定</span>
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
      <Dialog open={lockPopoverOpen && !isLocked && canViewHistory} onOpenChange={(open) => {
        if (!open) onCloseLockPopover();
      }}>
        <DialogContent className="p-5" onCloseAutoFocus={(event) => {
          event.preventDefault();
          moreButtonRef.current?.focus();
        }}>
          <form onSubmit={onLockConfirm} className="space-y-4">
            <DialogTitle className="text-lg font-semibold">定稿锁定</DialogTitle>
            <DialogDescription className="text-sm text-ink-muted">
              锁定后所有成员都不能修改正文，但仍可按权限讨论。定稿不代表此版已核验。
            </DialogDescription>
            <label className="block space-y-1.5 text-sm">
              <span>定稿备注（可选）</span>
              <input className="nt-input w-full" value={lockReasonInput ?? ''} maxLength={200}
                onChange={(event) => onLockReasonChange?.(event.target.value)} />
            </label>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">复审提醒</legend>
              <div className="flex flex-wrap gap-2">
                {([
                  { id: 'none', label: '不设置' },
                  { id: '30d', label: '30 日后' },
                  { id: '90d', label: '90 日后' },
                  { id: '180d', label: '180 日后' },
                  { id: 'custom', label: '自定义日期' },
                ] as const).map(({ id, label }) => (
                  <Button key={id} type="button" size="sm" aria-pressed={lockReviewPreset === id}
                    variant={lockReviewPreset === id ? 'subtle' : 'outline'}
                    onClick={() => onLockReviewPresetChange?.(id)}>{label}</Button>
                ))}
              </div>
              {lockReviewPreset === 'custom' && (
                <input type="date" aria-label="自定义复审到期日" className="nt-input mt-2 w-full"
                  value={lockReviewDateInput} onChange={(event) => onLockReviewDateChange?.(event.target.value)} />
              )}
            </fieldset>
            <div className="flex justify-end gap-2 border-t border-line pt-3">
              <Button type="button" variant="ghost" onClick={onCloseLockPopover}>取消</Button>
              <Button type="submit" variant="accent">确认定稿</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </header>
  );
};
