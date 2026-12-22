import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DiscussionComposer } from '../src/components/Editor/DiscussionComposer';
import { createDiscussionSession } from '../src/components/Editor/discussionSession';
import { EditorHeader, type EditorHeaderProps } from '../src/components/Editor/EditorHeader';
import { workspaceFileListState } from '../src/components/Settings/tabs/StorageQuotaView';
import { Button, SegmentedControl, TooltipProvider } from '../src/components/ui';

const noop = () => {};
const baseHeader: EditorHeaderProps = {
  docEmoji: 'emblem:folio',
  localTitle: '批4合成阅读',
  workspaceName: '测试空间',
  breadcrumbs: [],
  isSidebarOpen: true,
  isFocusMode: false,
  isFullWidth: false,
  showFormattingBar: false,
  isOutlineOpen: false,
  resolvedTheme: 'dark',
  isConnected: true,
  isSynced: true,
  isSaving: true,
  saveFailed: false,
  hasProviderOrToken: true,
  activeUsers: [],
  isLocked: false,
  lockState: { docId: 'doc-1', isLocked: false, lockedBy: null, lockedByName: null, lockedAt: null, lockReason: null },
  canUnlock: false,
  canViewHistory: false,
  isEditorReadOnly: true,
  isFavorite: false,
  lockPopoverOpen: false,
  onToggleLockPopover: noop,
  onLockConfirm: noop,
  onCloseLockPopover: noop,
  onUnlock: noop,
  onToggleFormattingBar: noop,
  onToggleFullWidth: noop,
  onToggleTheme: noop,
  onToggleOutline: noop,
  onTriggerImportMarkdown: noop,
};

const header = (props: Partial<EditorHeaderProps>) => renderToStaticMarkup(
  <TooltipProvider><EditorHeader {...baseHeader} {...props} /></TooltipProvider>,
);
const primaryActions = (html: string) => Array.from(html.matchAll(/data-noter-primary-action="([^"]+)"/g), m => m[1]);

describe('Atelier stage 4 visible actions', () => {
  it('puts editing first for an editable reader and finishing first while writing, with honest sync status', () => {
    const shared = {
      canSwitchReadMode: true, onToggleViewOnlyMode: noop, canViewHistory: true,
      onOpenShare: noop, onOpenComments: noop, discussionAvailable: true,
    };
    const reading = header({ ...shared, isViewOnlyMode: true });
    const writing = header({ ...shared, isEditorReadOnly: false });
    expect(primaryActions(reading)).toEqual(['edit']);
    expect(primaryActions(writing)).toEqual(['finish']);
    expect(writing).toContain('aria-label="完成编辑"');
    expect(writing).toContain('保存中');
    expect(writing).not.toContain('已保存');
    expect(writing).toContain('aria-label="分享"');
  });

  it('promotes a genuine discussion in locked/read-only viewing, not an unavailable or visitor action', () => {
    expect(primaryActions(header({ isLocked: true, onOpenComments: noop, discussionAvailable: true })))
      .toEqual(['discussion']);
    expect(primaryActions(header({ onOpenComments: noop, discussionAvailable: false }))).toEqual([]);
    expect(primaryActions(header({ onOpenComments: noop, discussionAvailable: true, localDiscussion: true })))
      .toEqual([]);
    expect(header({})).not.toContain('aria-label="本页讨论"');
  });

  it('labels the real local-only discussion interaction', () => {
    const onPublish = async () => true;
    const html = renderToStaticMarkup(
      <DiscussionComposer session={createDiscussionSession()} onPublish={onPublish} localOnly />,
    );
    expect(html).toContain('本地体验讨论，不会同步到团队。');
    expect(html).toContain('发布讨论');
  });

  it('does not label unknown or paginated data as empty, and separates filtered zero from whole-library zero', () => {
    expect(workspaceFileListState(false, 0, false, false)).toBe('unknown');
    expect(workspaceFileListState(true, 0, true, false)).toBe('unknown');
    expect(workspaceFileListState(true, 0, false, false)).toBe('empty');
    expect(workspaceFileListState(true, 0, false, true)).toBe('filtered-empty');
    expect(workspaceFileListState(true, 1, false, true)).toBe('files');
  });

  it('uses control edges and full focus indicators, without repurposing decorative borders', () => {
    const html = renderToStaticMarkup(
      <>
        <Button variant="outline">返回</Button>
        <SegmentedControl ariaLabel="讨论筛选" value="all" onValueChange={noop} options={[{ value: 'all', label: '全部' }]} />
      </>,
    );
    expect(html).toContain('border-control');
    expect(html.match(/nt-focus/g)?.length).toBe(2);
    expect(html).not.toContain('ring-accent/40');
  });
});
