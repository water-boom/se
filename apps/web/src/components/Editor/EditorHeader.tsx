import React from 'react';
import {
  History,
  Lock,
  MessageSquare,
  PanelRight,
  Paperclip,
  Search,
  Share2,
  Star,
  Unlock,
} from 'lucide-react';
import { BreadcrumbItem, LockState } from '../../services/knowledgeBaseStore';
import type { CollabUser } from './hooks/useCollabConnection';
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
  isLockSubmitting?: boolean;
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
    localTitle,
    workspaceName,
    breadcrumbs,
    isSidebarOpen,
    isFocusMode,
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
    onOpenShare,
    shareAvailabilityNote,
    onToggleFavorite,
    onOpenComments,
    discussionAvailable = false,
    localDiscussion = false,
    onToggleOutline,
    onExport,
    onOpenAttachments,
    onOpenVersions,
    onTriggerImportMarkdown,
  } = props;

  const moreButtonRef = React.useRef<HTMLButtonElement>(null);
  const documentTitle = localTitle || breadcrumbs[breadcrumbs.length - 1]?.title || '无标题知识页';
  const ancestorPages = breadcrumbs.slice(0, -1);
  const hasModeAction = Boolean(canSwitchReadMode && onToggleViewOnlyMode);
  const discussionIsPrimary =
    !hasModeAction && isEditorReadOnly && discussionAvailable && !localDiscussion;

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
            <Search size={15} aria-hidden="true" />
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
        {canViewHistory && onOpenShare && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenShare}
            aria-label="分享"
            className="noter-docbar-control noter-docbar-share"
            title={shareAvailabilityNote || (isLocked ? '查看已有链接与权限；本页已定稿' : '分享与访问权限')}
          >
            <Share2 size={14} aria-hidden="true" />
            <span className="noter-docbar-label">{shareAvailabilityNote ? '分享条件' : '分享'}</span>
          </Button>
        )}
        {(onToggleFavorite || onOpenComments || onOpenAttachments || (canViewHistory && onOpenVersions) || canViewHistory || isLocked) && (
          <span className="noter-docbar-divider" aria-hidden="true" />
        )}
        {onToggleFavorite && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleFavorite}
            aria-label={isFavorite ? '取消星标收藏' : '加入星标收藏'}
            aria-pressed={isFavorite}
            title={isFavorite ? '取消星标收藏' : '加入星标收藏'}
            className="noter-docbar-control hidden sm:inline-flex"
          >
            <Star
              size={15}
              aria-hidden="true"
              className={isFavorite ? 'fill-accent text-accent' : undefined}
            />
          </Button>
        )}
        {onOpenComments && (
          <Button
            type="button"
            variant={discussionIsPrimary ? 'default' : 'ghost'}
            size={discussionIsPrimary ? 'sm' : commentCount ? 'sm' : 'icon'}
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
            <MessageSquare size={15} aria-hidden="true" />
            {discussionIsPrimary && <span className="noter-docbar-label">批注</span>}
            {Boolean(commentCount) && (
              <span className="noter-docbar-count" aria-hidden="true">
                {commentCount! > 99 ? '99+' : commentCount}
              </span>
            )}
          </Button>
        )}
        {onOpenAttachments && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onOpenAttachments}
            aria-label="文档附件资产"
            className="noter-docbar-control hidden min-[390px]:inline-flex"
            title="查看与下载附件"
          >
            <Paperclip size={15} aria-hidden="true" />
          </Button>
        )}
        {canViewHistory && onOpenVersions && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onOpenVersions}
            aria-label="版本历史"
            title="版本历史"
            className="noter-docbar-control hidden md:inline-flex"
          >
            <History size={15} aria-hidden="true" />
          </Button>
        )}
        {!isLocked && canViewHistory && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onToggleLockPopover()}
            aria-label="定稿锁定"
            title="定稿锁定"
            className="noter-docbar-control hidden md:inline-flex"
          >
            <Lock size={15} aria-hidden="true" />
          </Button>
        )}
        {isLocked && canUnlock && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onUnlock}
            aria-label="解除定稿锁定"
            title="解除定稿锁定"
            className="noter-docbar-control hidden text-accent-deep hover:bg-accent-soft md:inline-flex"
          >
            <Unlock size={15} aria-hidden="true" />
          </Button>
        )}
        {isLocked && !canUnlock && (
          <span
            aria-label="已定稿锁定"
            title="已定稿只读"
            className="noter-docbar-lock-badge hidden md:inline-flex"
          >
            <Lock size={14} aria-hidden="true" />
          </span>
        )}
        <span className="noter-docbar-divider noter-docbar-extra" aria-hidden="true" />
        <Button type="button" variant="ghost" size="icon" onClick={onToggleOutline} aria-label="上下文检查器" aria-expanded={isOutlineOpen} className="noter-docbar-control noter-docbar-extra" title="本页大纲与信息">
          <PanelRight size={15} aria-hidden="true" />
        </Button>
        <EditorMoreMenu
          onOpenAttachments={onOpenAttachments}
          onOpenVersions={canViewHistory ? onOpenVersions : undefined}
          onToggleOutline={onToggleOutline}
          moreButtonRef={moreButtonRef}
          isLocked={isLocked}
          canUnlock={canUnlock}
          canViewHistory={canViewHistory}
          isEditorReadOnly={isEditorReadOnly}
          isFavorite={isFavorite}
          readFirstEnabled={readFirstEnabled}
          canSaveAsTemplate={canSaveAsTemplate}
          canDuplicate={canDuplicate}
          onReadFirstPreferenceChange={onReadFirstPreferenceChange}
          onToggleLockPopover={onToggleLockPopover}
          onUnlock={onUnlock}
          onToggleFavorite={onToggleFavorite}
          onDuplicateDoc={onDuplicateDoc}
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
        isSubmitting={props.isLockSubmitting}
      />
    </header>
  );
};
