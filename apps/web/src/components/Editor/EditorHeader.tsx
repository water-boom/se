import React from 'react';
import { PanelRight, MessageSquare, Share2, Paperclip, Search, Focus } from 'lucide-react';
import { toast } from 'sonner';
import { BreadcrumbItem, LockState } from '../../services/knowledgeBaseStore';
import type { CollabUser } from './hooks/useCollabConnection';
import { copyTextToClipboard } from '../../lib/clipboard';
import { buildWorkspacePath } from '../../services/workspaceNavigation';
import { Button } from '../ui';
import { EditorBreadcrumbs } from './header/EditorBreadcrumbs';
import { EditorSyncStatus } from './header/EditorSyncStatus';
import { EditorModeSwitch } from './header/EditorModeSwitch';
import { EditorMoreMenu } from './header/EditorMoreMenu';
import { EditorLockDialog } from './header/EditorLockDialog';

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
  shareAvailabilityNote?: string;
  onToggleFavorite?: () => void;
  onOpenComments?: () => void;
  discussionAvailable?: boolean;
  localDiscussion?: boolean;
  onDiscussSelection?: () => void;
  onOpenVersions?: () => void;
  onToggleFormattingBar: () => void;
  onToggleFullWidth: () => void;
  onToggleFocusMode?: () => void;
  onToggleTheme?: () => void;
  onToggleOutline: () => void;
  onToggleExportMenu?: (e: React.MouseEvent) => void;
  onExport?: (format: 'markdown' | 'html' | 'pdf' | 'docx') => void;
  onCloseExportMenu?: () => void;
  onToggleMoreMenu?: (e: React.MouseEvent) => void;
  onOpenAttachments?: () => void;
  onTriggerImportMarkdown: () => void;
  onCloseMoreMenu?: () => void;
}

export const EditorHeader: React.FC<EditorHeaderProps> = (props) => {
  const {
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
    shareAvailabilityNote,
    onToggleFavorite,
    onOpenComments,
    discussionAvailable = false,
    localDiscussion = false,
    onToggleFormattingBar,
    onToggleFullWidth,
    onToggleFocusMode,
    onToggleOutline,
    onExport,
    onOpenAttachments,
    onTriggerImportMarkdown,
  } = props;

  const moreButtonRef = React.useRef<HTMLButtonElement>(null);
  const documentTitle = localTitle || breadcrumbs[breadcrumbs.length - 1]?.title || '无标题知识页';
  const ancestorPages = breadcrumbs.slice(0, -1);
  const hasModeAction = Boolean(canSwitchReadMode && onToggleViewOnlyMode);
  const discussionIsPrimary =
    !hasModeAction && isEditorReadOnly && discussionAvailable && !localDiscussion;

  const handleCopyPageLink = async () => {
    if (onCopyPageLink) {
      onCopyPageLink();
      return;
    }
    const targetUrl = docId
      ? `${window.location.origin}${buildWorkspacePath(workspaceId, docId)}`
      : window.location.href;
    const copied = await copyTextToClipboard(targetUrl);
    if (copied) toast.success('已复制页面链接');
    else toast.error('复制失败：请检查浏览器剪贴板权限或手动复制地址栏链接');
  };

  return (
    <header className="noter-docbar">
      <EditorBreadcrumbs
        workspaceName={workspaceName}
        documentTitle={documentTitle}
        ancestorPages={ancestorPages}
        isSidebarOpen={isSidebarOpen}
        isFocusMode={isFocusMode}
        onToggleSidebar={onToggleSidebar}
        onNavigateHome={onNavigateHome}
        onSelectDoc={onSelectDoc}
      />
      <div className="noter-docbar-actions">
        {!isSidebarOpen && onOpenSearch && (
          <Button variant="ghost" size="icon" onClick={onOpenSearch} aria-label="全局检索" title="全局检索 (Ctrl+K)" className="noter-docbar-control noter-docbar-extra">
            <Search size={16} aria-hidden="true" />
          </Button>
        )}
        <EditorSyncStatus
          isConnected={isConnected}
          isSynced={isSynced}
          isSaving={isSaving}
          saveFailed={saveFailed}
          hasProviderOrToken={hasProviderOrToken}
          activeUsers={activeUsers}
        />
        {canSwitchReadMode && onToggleViewOnlyMode && (
          <EditorModeSwitch isViewOnlyMode={isViewOnlyMode} onToggleViewOnlyMode={onToggleViewOnlyMode} />
        )}
        {onOpenComments && (
          <Button
            type="button"
            variant={discussionIsPrimary ? 'default' : 'ghost'}
            size="sm"
            onClick={onOpenComments}
            data-noter-primary-action={discussionIsPrimary ? 'discussion' : undefined}
            className={'noter-docbar-control noter-discussion-trigger' + (discussionIsPrimary ? ' noter-docbar-primary' : '')}
            aria-label="本页批注"
            aria-expanded={commentsOpen}
            aria-controls={commentsOpen ? 'noter-doc-context' : undefined}
            title={localDiscussion
              ? '本地体验讨论，不会同步到团队'
              : commentCount ? `本页批注 · ${commentCount} 条未解决批注` : '本页批注'}
          >
            <MessageSquare size={16} aria-hidden="true" />
            <span className="noter-docbar-label">批注</span>
            {Boolean(commentCount) && (
              <span className="noter-docbar-count" aria-hidden="true">
                {commentCount! > 99 ? '99+' : commentCount}
              </span>
            )}
          </Button>
        )}
        {onOpenAttachments && (
          <Button type="button" variant="ghost" size="sm" onClick={onOpenAttachments} aria-label="文档附件资产" className="noter-docbar-control hidden min-[390px]:inline-flex" title="查看与下载附件">
            <Paperclip size={15} aria-hidden="true" />
          </Button>
        )}
        {canViewHistory && onOpenShare && (
          <Button type="button" variant="ghost" size="sm" onClick={onOpenShare} aria-label="分享" className="noter-docbar-control noter-docbar-share" title={shareAvailabilityNote || (isLocked ? '查看已有链接与权限；本页已定稿' : '分享与访问权限')}>
            <Share2 size={15} aria-hidden="true" />
            <span className="noter-docbar-label">{shareAvailabilityNote ? '分享条件' : '分享'}</span>
          </Button>
        )}
        <Button type="button" variant="ghost" size="icon" onClick={onToggleOutline} aria-label="上下文检查器" aria-expanded={isOutlineOpen} className="noter-docbar-control noter-docbar-extra" title="本页大纲与信息">
          <PanelRight size={16} aria-hidden="true" />
        </Button>
        {onToggleFocusMode && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleFocusMode}
            aria-label={isFocusMode ? '退出专注模式' : '进入专注模式'}
            aria-pressed={isFocusMode}
            className="noter-docbar-control hidden md:inline-flex"
            title={isFocusMode ? '退出专注模式 (Ctrl+.)' : '进入专注模式 (Ctrl+.)'}
          >
            <Focus size={16} aria-hidden="true" />
          </Button>
        )}
        <EditorMoreMenu
          onOpenAttachments={onOpenAttachments}
          onToggleFocusMode={onToggleFocusMode}
          isFocusMode={isFocusMode}
          onToggleOutline={onToggleOutline}
          moreButtonRef={moreButtonRef}
          isFullWidth={isFullWidth}
          showFormattingBar={showFormattingBar}
          isLocked={isLocked}
          canUnlock={canUnlock}
          canViewHistory={canViewHistory}
          isEditorReadOnly={isEditorReadOnly}
          isFavorite={isFavorite}
          readFirstEnabled={readFirstEnabled}
          canSaveAsTemplate={canSaveAsTemplate}
          canDuplicate={canDuplicate}
          onReadFirstPreferenceChange={onReadFirstPreferenceChange}
          onToggleFullWidth={onToggleFullWidth}
          onToggleLockPopover={onToggleLockPopover}
          onUnlock={onUnlock}
          onToggleFavorite={onToggleFavorite}
          onCopyPageLink={() => void handleCopyPageLink()}
          onDuplicateDoc={onDuplicateDoc}
          onToggleFormattingBar={onToggleFormattingBar}
          onOpenSaveAsTemplate={onOpenSaveAsTemplate}
          onExport={onExport}
          onTriggerImportMarkdown={onTriggerImportMarkdown}
        />
      </div>
      <EditorLockDialog
        open={lockPopoverOpen && !isLocked && canViewHistory}
        returnFocusRef={moreButtonRef}
        lockReasonInput={lockReasonInput}
        lockReviewPreset={lockReviewPreset}
        lockReviewDateInput={lockReviewDateInput}
        onLockReasonChange={onLockReasonChange}
        onLockReviewPresetChange={onLockReviewPresetChange}
        onLockReviewDateChange={onLockReviewDateChange}
        onLockConfirm={onLockConfirm}
        onCloseLockPopover={onCloseLockPopover}
      />
    </header>
  );
};
