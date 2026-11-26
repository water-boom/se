import React from 'react';
import {
  Lock,
  Unlock,
  History,
  MessageSquare,
  Download,
  Star,
  PanelLeftClose,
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
} from 'lucide-react';
import { BreadcrumbItem, LockState } from '../../services/knowledgeBaseStore';
import { CollabUser } from './CollabEditor';
import { DocEmblemIcon } from './emblems';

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
  isFavorite: boolean;
  commentCount: number;
  lockPopoverOpen: boolean;
  lockReasonInput: string;
  exportMenuOpen: boolean;
  moreMenuOpen: boolean;
  lockPopoverRef: React.RefObject<HTMLDivElement>;
  exportMenuRef: React.RefObject<HTMLDivElement>;
  moreMenuRef: React.RefObject<HTMLDivElement>;
  onToggleSidebar?: () => void;
  onNavigateHome?: () => void;
  onSelectDoc?: (docId: string) => void;
  onOpenSearch?: () => void;
  onToggleLockPopover: (e: React.MouseEvent) => void;
  onLockReasonChange: (val: string) => void;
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
  onToggleExportMenu: (e: React.MouseEvent) => void;
  onExport?: (format: 'markdown' | 'html' | 'pdf' | 'docx') => void;
  onCloseExportMenu: () => void;
  onToggleMoreMenu: (e: React.MouseEvent) => void;
  onOpenAudit?: () => void;
  onOpenAttachments?: () => void;
  onTriggerImportMarkdown: () => void;
  onCloseMoreMenu: () => void;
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
  isFavorite,
  commentCount,
  lockPopoverOpen,
  lockReasonInput,
  exportMenuOpen,
  moreMenuOpen,
  lockPopoverRef,
  exportMenuRef,
  moreMenuRef,
  onToggleSidebar,
  onNavigateHome,
  onSelectDoc,
  onOpenSearch,
  onToggleLockPopover,
  onLockReasonChange,
  onLockConfirm,
  onCloseLockPopover,
  onUnlock,
  onOpenShare,
  onToggleFavorite,
  onOpenComments,
  onOpenVersions,
  onToggleFormattingBar,
  onToggleFullWidth,
  onToggleFocusMode,
  onToggleTheme,
  onToggleOutline,
  onToggleExportMenu,
  onExport,
  onCloseExportMenu,
  onToggleMoreMenu,
  onOpenAudit,
  onOpenAttachments,
  onTriggerImportMarkdown,
  onCloseMoreMenu,
}) => {
  return (
    <header className="nt-editor-header h-12 px-3 sm:px-4 border-b border-[var(--nt-line)] flex items-center justify-between gap-3 bg-[var(--nt-topbar)] backdrop-blur-md sticky top-0 z-30">
      {/* Left: Sidebar Toggle + Breadcrumb Trail */}
      <div className="flex items-center gap-2 text-xs min-w-0 flex-1 overflow-hidden">
        {!isSidebarOpen && !isFocusMode && onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="nt-icon-btn w-7 h-7 inline-flex items-center justify-center flex-shrink-0"
            title="展开侧边栏 (Ctrl+\)"
            aria-label="展开侧边栏"
          >
            <PanelLeftClose size={14} className="rotate-180" />
          </button>
        )}

        <nav aria-label="文档面包屑导航" className="flex items-center gap-1.5 min-w-0 truncate">
          <ol className="flex items-center gap-1.5 min-w-0 truncate list-none m-0 p-0">
            <li className="flex items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={onNavigateHome}
                className="text-[var(--nt-subtle)] hover:text-[var(--nt-ink)] transition-colors max-w-[110px] sm:max-w-[150px] truncate"
                title={`返回 ${workspaceName} 概览`}
              >
                {workspaceName}
              </button>
            </li>
            {breadcrumbs.length > 0 ? (
              breadcrumbs.map((item, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <li key={item.id} className="flex items-center gap-1.5 truncate">
                    <span aria-hidden="true" className="text-[var(--nt-subtle)] opacity-45">
                      /
                    </span>
                    {isLast ? (
                      <div
                        aria-current="page"
                        className="flex items-center gap-1.5 truncate text-[var(--nt-ink)] font-medium"
                      >
                        <DocEmblemIcon
                          icon={docEmoji || item.icon}
                          size={13}
                          className="text-[var(--nt-muted)] flex-shrink-0"
                        />
                        <span className="truncate max-w-[140px] sm:max-w-[220px] md:max-w-[260px]">
                          {localTitle || item.title || '无标题文稿'}
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectDoc?.(item.id)}
                        className="flex items-center gap-1 text-[var(--nt-subtle)] hover:text-[var(--nt-ink)] transition-colors truncate max-w-[100px] sm:max-w-[140px]"
                        title={`跳转到 ${item.title}`}
                      >
                        <span className="truncate">{item.title}</span>
                      </button>
                    )}
                  </li>
                );
              })
            ) : (
              <li className="flex items-center gap-1.5 truncate">
                <span aria-hidden="true" className="text-[var(--nt-subtle)] opacity-45">
                  /
                </span>
                <div
                  aria-current="page"
                  className="flex items-center gap-1.5 truncate text-[var(--nt-ink)] font-medium"
                >
                  <DocEmblemIcon icon={docEmoji} size={13} className="text-[var(--nt-muted)]" />
                  <span className="truncate max-w-xs sm:max-w-md">
                    {localTitle || '无标题文稿'}
                  </span>
                </div>
              </li>
            )}
          </ol>
        </nav>
      </div>

      {/* Center: Search Whisper Trigger */}
      {onOpenSearch && (
        <div className="hidden lg:flex justify-center flex-shrink-0 w-[240px]">
          <button
            type="button"
            onClick={onOpenSearch}
            className="h-[30px] w-full px-2.5 rounded-[7px] border border-[var(--nt-line)] bg-[var(--nt-surface)] hover:border-[var(--nt-line-strong)] text-[var(--nt-subtle)] hover:text-[var(--nt-muted)] text-xs inline-flex items-center gap-2 transition-colors"
          >
            <Search size={12.5} />
            <span className="truncate">检索文稿或指令...</span>
            <span className="kbd-key ml-auto">Ctrl K</span>
          </button>
        </div>
      )}

      {/* Right: Collaborators, Sync Whisper, Share Pill & Quiet Controls */}
      <div className="flex items-center gap-1 select-none text-xs flex-shrink-0">
        {activeUsers.length > 0 && (
          <div className="hidden xl:flex items-center mr-1.5 -space-x-1.5">
            {activeUsers.slice(0, 3).map((user, idx) => (
              <span
                key={idx}
                title={user.name}
                className="w-[22px] h-[22px] rounded-full border-[1.5px] border-[var(--nt-canvas)] bg-[var(--nt-subtle-bg)] text-[var(--nt-muted)] text-[9.5px] font-semibold font-mono-tabular inline-flex items-center justify-center"
              >
                {user.name.slice(0, 2).toUpperCase()}
              </span>
            ))}
            {activeUsers.length > 3 && (
              <span className="w-[22px] h-[22px] rounded-full border-[1.5px] border-[var(--nt-canvas)] bg-[var(--nt-subtle-bg)] text-[var(--nt-muted)] text-[9px] font-semibold font-mono-tabular inline-flex items-center justify-center">
                +{activeUsers.length - 3}
              </span>
            )}
          </div>
        )}

        {/* Quiet Sync Whisper */}
        <div className="hidden sm:flex items-center gap-1.5 px-2 text-[11.5px] text-[var(--nt-subtle)] whitespace-nowrap">
          <span
            className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
              saveFailed
                ? 'bg-[var(--nt-accent)]'
                : isConnected && isSynced
                  ? 'bg-[var(--nt-status-ready)]'
                  : 'bg-[var(--nt-subtle)]'
            }`}
          />
          <span>
            {saveFailed
              ? '保存异常'
              : isSynced && isConnected
                ? isSaving
                  ? '正在同步'
                  : '已同步'
                : isConnected
                  ? '连接中'
                  : !hasProviderOrToken
                    ? '本地文稿'
                    : '只读'}
          </span>
        </div>

        {/* Locked Indicator Pill (only shown prominently when locked) */}
        {isLocked && (
          <button
            type="button"
            onClick={() => canUnlock && onUnlock()}
            disabled={!canUnlock}
            className={`hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-[6px] text-[11px] font-medium transition-colors mr-1 ${
              canUnlock
                ? 'bg-[var(--nt-accent-soft)] text-[var(--nt-accent)] border border-[var(--nt-accent-border)] hover:opacity-85'
                : 'bg-[var(--nt-subtle-bg)] text-[var(--nt-muted)] cursor-not-allowed'
            }`}
            title={
              canUnlock
                ? '点击解除定稿锁定'
                : `已由 ${lockState.lockedByName || '管理员'} 定稿锁定`
            }
          >
            <Lock size={11} />
            <span>已定稿</span>
          </button>
        )}

        {/* Monochrome Primary Share Pill */}
        {canViewHistory && (
          <button
            type="button"
            onClick={onOpenShare}
            className="h-7 px-3 rounded-[6px] text-xs font-medium bg-[var(--nt-ink)] text-[var(--nt-canvas)] hover:opacity-85 transition-opacity whitespace-nowrap flex-shrink-0 mr-1"
            title="分享与访问权限"
          >
            分享
          </button>
        )}

        <span className="w-px h-3.5 bg-[var(--nt-line)] mx-0.5" aria-hidden="true" />

        {/* Comments Drawer Trigger */}
        <button
          type="button"
          onClick={onOpenComments}
          className="nt-icon-btn h-7 px-2 inline-flex items-center gap-1 relative"
          title="文稿批注与讨论"
          aria-label="文稿批注与讨论"
        >
          <MessageSquare size={14} strokeWidth={1.5} />
          {commentCount > 0 && (
            <span className="text-[10.5px] font-mono-tabular font-semibold text-[var(--nt-accent)]">
              {commentCount}
            </span>
          )}
        </button>

        {/* Version History */}
        {canViewHistory && (
          <button
            type="button"
            onClick={onOpenVersions}
            className="nt-icon-btn w-7 h-7 inline-flex items-center justify-center"
            title="历史版本快照"
            aria-label="历史版本快照"
          >
            <History size={14} strokeWidth={1.5} />
          </button>
        )}

        {/* Reading Width Toggle */}
        <button
          type="button"
          onClick={onToggleFullWidth}
          aria-pressed={isFullWidth}
          className={`nt-icon-btn w-7 h-7 hidden sm:inline-flex items-center justify-center ${
            isFullWidth ? 'is-active' : ''
          }`}
          title={isFullWidth ? '切换为标准阅读宽度' : '切换为宽幅阅读'}
          aria-label={isFullWidth ? '切换为标准阅读宽度' : '切换为宽幅阅读'}
        >
          {isFullWidth ? <Minimize2 size={14} strokeWidth={1.5} /> : <Maximize2 size={14} strokeWidth={1.5} />}
        </button>

        {/* Focus Mode Toggle */}
        {onToggleFocusMode && (
          <button
            type="button"
            onClick={onToggleFocusMode}
            aria-pressed={isFocusMode}
            className={`nt-icon-btn w-7 h-7 hidden sm:inline-flex items-center justify-center ${
              isFocusMode ? 'is-active' : ''
            }`}
            title={isFocusMode ? '退出专注写作 (Ctrl+.)' : '专注阅读与写作 (Ctrl+.)'}
            aria-label={isFocusMode ? '退出专注写作' : '专注阅读与写作'}
          >
            <Focus size={14} strokeWidth={1.5} />
          </button>
        )}

        {/* Right Outline Inspector Toggle */}
        <button
          type="button"
          onClick={onToggleOutline}
          aria-pressed={isOutlineOpen}
          className={`nt-icon-btn w-7 h-7 inline-flex items-center justify-center ${
            isOutlineOpen ? 'is-active' : ''
          }`}
          title={isOutlineOpen ? '收起右侧大纲' : '展开右侧大纲'}
          aria-label="文档大纲"
        >
          <PanelRight size={14} strokeWidth={1.5} />
        </button>

        {/* Theme Switch */}
        <button
          type="button"
          onClick={onToggleTheme}
          className="nt-icon-btn w-7 h-7 inline-flex items-center justify-center"
          title={resolvedTheme === 'dark' ? '切换宣纸浅色' : '切换墨玉深色'}
          aria-label={resolvedTheme === 'dark' ? '切换浅色外观' : '切换深色外观'}
        >
          {resolvedTheme === 'dark' ? <Sun size={14} strokeWidth={1.5} /> : <Moon size={14} strokeWidth={1.5} />}
        </button>

        {/* Overflow Menu: Lock, Favorite, Export, Formatting Bar, Audit, Attachments, Import */}
        <div className="relative" ref={moreMenuRef}>
          <button
            type="button"
            onClick={onToggleMoreMenu}
            className="nt-icon-btn w-7 h-7 inline-flex items-center justify-center"
            title="更多文稿操作"
            aria-label="更多文稿操作"
          >
            <MoreHorizontal size={14} strokeWidth={1.5} />
          </button>

          {moreMenuOpen && (
            <div className="nt-popover absolute right-0 top-full mt-1.5 w-52 py-1.5 z-40 text-xs text-[var(--nt-ink)]">
              {onToggleFavorite && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleFavorite();
                    onCloseMoreMenu();
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--nt-hover)] flex items-center justify-between"
                >
                  <span className="flex items-center gap-2">
                    <Star
                      size={13}
                      className={isFavorite ? 'text-[var(--nt-accent)] fill-[var(--nt-accent)]' : 'text-[var(--nt-muted)]'}
                    />
                    <span>{isFavorite ? '取消星标收藏' : '加入星标收藏'}</span>
                  </span>
                </button>
              )}

              {(canViewHistory || isLocked) && (
                <div ref={lockPopoverRef} className="relative">
                  {isLocked ? (
                    <button
                      type="button"
                      disabled={!canUnlock}
                      onClick={() => {
                        if (canUnlock) {
                          onUnlock();
                          onCloseMoreMenu();
                        }
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-[var(--nt-hover)] flex items-center gap-2 text-[var(--nt-accent)] disabled:opacity-50"
                    >
                      <Lock size={13} />
                      <span>{canUnlock ? '解除定稿锁定' : '已定稿只读'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onToggleLockPopover}
                      className="w-full px-3 py-1.5 text-left hover:bg-[var(--nt-hover)] flex items-center gap-2"
                    >
                      <Unlock size={13} className="text-[var(--nt-muted)]" />
                      <span>定稿治理锁定…</span>
                    </button>
                  )}

                  {lockPopoverOpen && (
                    <form
                      onSubmit={onLockConfirm}
                      onClick={(e) => e.stopPropagation()}
                      className="mx-2 my-1.5 p-2.5 rounded-lg bg-[var(--nt-sidebar)] border border-[var(--nt-line)] space-y-2"
                    >
                      <div className="text-[11px] font-medium text-[var(--nt-ink)]">冻结文稿为定稿只读</div>
                      <input
                        type="text"
                        value={lockReasonInput}
                        onChange={(e) => onLockReasonChange(e.target.value)}
                        placeholder="锁定原因（可选）"
                        maxLength={200}
                        className="nt-input w-full px-2 py-1 text-[11px]"
                      />
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={onCloseLockPopover}
                          className="px-2 py-1 text-[11px] text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] rounded"
                        >
                          取消
                        </button>
                        <button
                          type="submit"
                          className="px-2.5 py-1 text-[11px] font-medium bg-[var(--nt-ink)] text-[var(--nt-canvas)] rounded"
                        >
                          锁定
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {!isEditorReadOnly && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleFormattingBar();
                    onCloseMoreMenu();
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--nt-hover)] flex items-center justify-between"
                >
                  <span className="flex items-center gap-2">
                    <Pilcrow size={13} className="text-[var(--nt-muted)]" />
                    <span>{showFormattingBar ? '隐藏顶部格式栏' : '显示顶部格式栏'}</span>
                  </span>
                </button>
              )}

              <div className="my-1 border-t border-[var(--nt-line)]" />

              <div ref={exportMenuRef}>
                <button
                  type="button"
                  onClick={onToggleExportMenu}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--nt-hover)] flex items-center justify-between"
                >
                  <span className="flex items-center gap-2">
                    <Download size={13} className="text-[var(--nt-muted)]" />
                    <span>导出文稿副本</span>
                  </span>
                  <span className="text-[10px] text-[var(--nt-subtle)]">MD / PDF</span>
                </button>

                {exportMenuOpen && (
                  <div className="mx-2 my-1 py-1 rounded-md bg-[var(--nt-sidebar)] border border-[var(--nt-line)]">
                    {(['markdown', 'html', 'pdf', 'docx'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => {
                          onExport?.(fmt);
                          onCloseExportMenu();
                          onCloseMoreMenu();
                        }}
                        className="w-full px-2.5 py-1 text-left text-[11px] hover:bg-[var(--nt-hover)] flex items-center justify-between"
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
                        <span className="font-mono-tabular text-[10px] text-[var(--nt-subtle)]">
                          .{fmt === 'markdown' ? 'md' : fmt}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {!isEditorReadOnly && (
                <button
                  type="button"
                  onClick={() => {
                    onCloseMoreMenu();
                    onTriggerImportMarkdown();
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--nt-hover)] flex items-center gap-2"
                >
                  <Upload size={13} className="text-[var(--nt-muted)]" />
                  <span>导入 Markdown (.md)</span>
                </button>
              )}

              {(canViewHistory || onOpenAttachments) && <div className="my-1 border-t border-[var(--nt-line)]" />}

              {canViewHistory && onOpenAudit && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenAudit();
                    onCloseMoreMenu();
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--nt-hover)] flex items-center gap-2"
                >
                  <Clock size={13} className="text-[var(--nt-muted)]" />
                  <span>修改记录与审计</span>
                </button>
              )}

              {onOpenAttachments && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenAttachments();
                    onCloseMoreMenu();
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--nt-hover)] flex items-center gap-2"
                >
                  <Paperclip size={13} className="text-[var(--nt-muted)]" />
                  <span>文档附件资产</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
