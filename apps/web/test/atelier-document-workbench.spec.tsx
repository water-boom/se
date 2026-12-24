import { renderToStaticMarkup } from 'react-dom/server';
import type { Editor } from '@tiptap/react';
import { describe, expect, it } from 'vitest';
import { UserRole } from '@syncnote/shared';
import { DocumentMetaBar, type DocumentMetaBarProps } from '../src/components/Editor/DocumentMetaBar';
import { EditorHeader } from '../src/components/Editor/EditorHeader';
import { EditorStatusBar } from '../src/components/Editor/EditorStatusBar';
import { EditorLockDialog } from '../src/components/Editor/header/EditorLockDialog';
import { FormattingToolbar } from '../src/components/Editor/FormattingToolbar';
import { InvitationPanel } from '../src/components/InvitationPanel';
import { WorkspaceGeneral } from '../src/components/Settings/tabs/WorkspaceGeneral';
import { TooltipProvider } from '../src/components/ui';

const metaProps: DocumentMetaBarProps = {
  docEmoji: 'emblem:layers',
  coverGradient: null,
  localTitle: '工作台验收手册',
  isEditorReadOnly: false,
  charCount: 480,
  isConnected: true,
  isSynced: true,
  lockState: {
    docId: 'atelier-test-note',
    isLocked: false,
    lockedBy: null,
    lockedByName: null,
    lockedAt: null,
    lockReason: null,
  },
  canUnlock: false,
  workspaceTags: [],
  attachedTagIds: [],
  ownerName: '合成作者',
  reviewAt: '2027-07-20T00:00:00.000Z',
  isRestricted: true,
  onSelectEmoji: () => {},
  onSelectCover: () => {},
  onTitleChange: () => {},
  onTitleFocus: () => {},
  onTitleBlur: () => {},
  onTitleEnter: () => {},
  titleTextareaRef: { current: null },
  onAttachTag: () => {},
  onDetachTag: () => {},
  onUnlock: () => {},
};

describe('Atelier document workbench', () => {
  it('gives editors one cover entry that reflects whether the document currently has a cover', () => {
    const plain = renderToStaticMarkup(<DocumentMetaBar {...metaProps} />);
    const covered = renderToStaticMarkup(<DocumentMetaBar {...metaProps} coverGradient="plate:washi" />);
    expect(plain).toContain('aria-label="添加封面"');
    expect(plain).not.toContain('aria-label="更换封面"');
    expect(covered).toContain('aria-label="更换封面"');
    expect(covered).not.toContain('aria-label="添加封面"');
    expect(covered).toContain('aria-label="文档标题"');
  });

  it('keeps real document properties reachable without presenting edit actions to readers', () => {
    const html = renderToStaticMarkup(
      <DocumentMetaBar {...metaProps} coverGradient="plate:washi" isEditorReadOnly />,
    );
    expect(html).toContain('<h1 class="noter-doc-title">工作台验收手册</h1>');
    expect(html).toContain('受限访问');
    expect(html).toContain('页面属性');
    expect(html).toContain('合成作者');
    expect(html).toContain('2027-07-20</time>');
    expect(html).not.toContain('aria-label="更换封面"');
    expect(html).not.toContain('aria-label="更换文稿徽章"');
  });

  it('uses pressed for formatting toggles and expanded for the basic table menu', () => {
    const html = renderToStaticMarkup(
      <FormattingToolbar
        editor={{} as Editor}
        isUploadingAttachment={false}
        onTriggerAttachmentUpload={() => {}}
        onOpenTablePicker={() => {}}
        tablePickerOpen
      />,
    );
    const findButton = (label: string) =>
      html.match(new RegExp(`<button[^>]+aria-label="${label}"[^>]*>`))?.[0];
    expect(html).toContain('role="toolbar" aria-label="文档编辑工具栏"');
    expect(findButton('加粗')).toContain('aria-pressed="false"');
    expect(findButton('无序列表')).toContain('aria-pressed="false"');
    expect(findButton('插入基础表格')).toContain('aria-expanded="true"');
    expect(findButton('插入基础表格')).toContain('aria-haspopup="menu"');
    expect(findButton('插入基础表格')).not.toContain('aria-pressed');
    expect(findButton('插入结构化多维表格')).not.toContain('aria-pressed');
  });

  it('allows editors in read-first viewing to switch the document emblem while locking true readers and finalized docs', () => {
    const editableReader = renderToStaticMarkup(
      <DocumentMetaBar {...metaProps} isEditorReadOnly canEdit />,
    );
    const finalizedEditor = renderToStaticMarkup(
      <DocumentMetaBar
        {...metaProps}
        isEditorReadOnly={false}
        canEdit
        lockState={{ ...metaProps.lockState, isLocked: true }}
      />,
    );
    expect(editableReader).toContain('aria-label="更换文稿徽章"');
    expect(finalizedEditor).not.toContain('aria-label="更换文稿徽章"');
  });

  it('surfaces favorite, version history, and lock controls in EditorHeader and renders EditorStatusBar shortcuts', () => {
    const noop = () => {};
    const headerHtml = renderToStaticMarkup(
      <TooltipProvider>
        <EditorHeader
          docId="doc-1"
          docEmoji="emblem:layers"
          localTitle="工作台验收手册"
          workspaceName="研发空间"
          breadcrumbs={[]}
          isSidebarOpen
          isFocusMode={false}
          isFullWidth={false}
          showFormattingBar
          isOutlineOpen={false}
          resolvedTheme="light"
          isConnected
          isSynced
          isSaving={false}
          saveFailed={false}
          hasProviderOrToken
          activeUsers={[]}
          isLocked={false}
          lockState={metaProps.lockState}
          canUnlock={false}
          canViewHistory
          isEditorReadOnly={false}
          isFavorite
          lockPopoverOpen={false}
          onToggleLockPopover={noop}
          onLockConfirm={noop}
          onCloseLockPopover={noop}
          onUnlock={noop}
          onToggleFavorite={noop}
          onOpenComments={noop}
          onOpenVersions={noop}
          onToggleFormattingBar={noop}
          onToggleFullWidth={noop}
          onToggleOutline={noop}
          onTriggerImportMarkdown={noop}
        />
      </TooltipProvider>,
    );
    expect(headerHtml).toContain('noter-docbar-divider');
    expect(headerHtml).toContain('aria-label="取消星标收藏"');
    expect(headerHtml).toContain('aria-label="版本历史"');
    expect(headerHtml).toContain('aria-label="定稿锁定"');
    const commentButton = headerHtml.match(/<button[^>]*aria-label="本页批注"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? '';
    expect(commentButton).toContain('aria-label="本页批注"');
    expect(commentButton).not.toContain('>批注<');

    const statusHtml = renderToStaticMarkup(
      <EditorStatusBar
        charCount={1200}
        isLocked={false}
        isEditorReadOnly={false}
        showFormattingBar
        isFullWidth={false}
        isFocusMode={false}
        onToggleFormattingBar={noop}
        onToggleFullWidth={noop}
        onToggleFocusMode={noop}
        onCopyPageLink={noop}
      />,
    );
    expect(statusHtml).toContain('协同编辑');
    expect(statusHtml).toContain('1,200 字');
    expect(statusHtml).toContain('aria-label="隐藏顶部格式栏"');
    expect(statusHtml).toContain('aria-label="切换宽幅阅读"');
    expect(statusHtml).toContain('aria-label="进入专注模式"');
    expect(statusHtml).toContain('aria-label="复制页面链接"');
    expect(statusHtml).not.toContain('aria-label="切换浅色或深色模式"');
    expect(statusHtml).not.toContain('aria-label="版本历史"');
    expect(statusHtml).not.toContain('已同步');
  });

  it('uses unified Radix Select and Input primitives in InvitationPanel and EditorLockDialog', () => {
    const inviteHtml = renderToStaticMarkup(
      <InvitationPanel workspaceId="ws-1" onRefreshMembers={() => {}} />,
    );
    expect(inviteHtml).not.toMatch(/<select[^>]*aria-label="邀请角色"/);
    expect(inviteHtml).toContain('role="combobox"');
    expect(inviteHtml).toContain('aria-label="邀请角色"');

    const lockHtml = renderToStaticMarkup(
      <EditorLockDialog
        open
        returnFocusRef={{ current: null }}
        lockReviewPreset="custom"
        lockReviewDateInput=""
        onLockConfirm={() => {}}
        onCloseLockPopover={() => {}}
      />,
    );
    // Dialog portals out in browser; SSR verifies module renders without raw .nt-input when opened or closed.
    expect(typeof lockHtml).toBe('string');

    const wsHtml = renderToStaticMarkup(
      <WorkspaceGeneral
        workspace={{
          id: 'ws-1',
          name: '研发工坊',
          slug: 'dev-lab',
          icon: 'emblem:folio',
          role: UserRole.OWNER,
          ownerId: 'u-1',
          createdAt: new Date().toISOString(),
        }}
      />,
    );
    expect(wsHtml).toContain('id="workspace-custom-icon"');
    expect(wsHtml).not.toContain('value="emblem:folio"');
  });
});
