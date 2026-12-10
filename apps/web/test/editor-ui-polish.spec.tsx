import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UserRole } from '@syncnote/shared';
import { formatAvatarInitials } from '../src/lib/utils';
import { buildSlashCommands, flattenSlashCommands } from '../src/components/Editor/slashCommands';
import { serializeBitableToMarkdown } from '../src/components/Editor/extensions/BitableExtension';
import { InlineCommentThreadCard } from '../src/components/Editor/InlineCommentPopover';
import { LeftSidebar } from '../src/components/Sidebar/LeftSidebar';
import { TooltipProvider } from '../src/components/ui';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Editor UI Polish & Hierarchy', () => {
  it('formats CJK names to a single crisp glyph so avatar circles never wrap or distort', () => {
    expect(formatAvatarInitials('本地用户')).toBe('本');
    expect(formatAvatarInitials('体验用户')).toBe('体');
    expect(formatAvatarInitials('Alex Chen')).toBe('AC');
    expect(formatAvatarInitials('alice')).toBe('AL');
    expect(formatAvatarInitials('')).toBe('访');
  });

  it('organizes SlashMenu into compact level-1 items with nested sub-options for lists and headings', () => {
    const items = buildSlashCommands(null, () => {});
    expect(items.length).toBeLessThanOrEqual(10);

    // Bitable must be exposed directly at level 1 without scrolling
    expect(items.some((item) => item.id === 'bitable')).toBe(true);

    // Bullet / ordered / task lists belong under a nested "分点列表" submenu
    const listGroup = items.find((item) => item.id === 'list-group');
    expect(listGroup?.children?.map((c) => c.id)).toEqual([
      'bullet-list',
      'ordered-list',
      'task-list',
    ]);

    // Leaf items remain searchable when flattened
    const flat = flattenSlashCommands(items);
    expect(flat.some((item) => item.id === 'task-list')).toBe(true);
    expect(flat.some((item) => item.id === 'bullet-list')).toBe(true);
    expect(flat.some((item) => item.id === 'ordered-list')).toBe(true);
    expect(flat.some((item) => item.id === 'bitable')).toBe(true);
  });

  it('serializes Bitable blocks cleanly to GFM Markdown tables', () => {
    const md = serializeBitableToMarkdown({
      title: '排期表',
      columns: [
        { id: 'c1', name: '任务', type: 'text' },
        { id: 'c2', name: '状态', type: 'status' },
      ],
      rows: [{ id: 'r1', cells: { c1: '功能验收', c2: '已定稿' } }],
    });
    expect(md).toContain('**排期表**');
    expect(md).toContain('| 任务 | 状态 |');
    expect(md).toContain('| 功能验收 | 已定稿 |');
  });

  it('makes the attachment picker discoverable for file, PDF, and ZIP searches', () => {
    const openPicker = vi.fn();
    const attachment = flattenSlashCommands(buildSlashCommands(null, openPicker))
      .find((item) => item.keywords.includes('附件'));

    expect(attachment?.keywords).toEqual(expect.arrayContaining(['file', 'pdf', 'zip']));
    attachment?.action?.();
    expect(openPicker).toHaveBeenCalledOnce();
  });

  it('keeps inline thread replies and resolve controls available on read-only/locked views when permitted', () => {
    const html = renderToStaticMarkup(
      <InlineCommentThreadCard
        cardRef={{ current: null }}
        position={{ top: 10, left: 20 }}
        comment={{
          id: 'c-locked',
          docId: 'doc-locked',
          parentId: null,
          anchorMarkId: 'mark-locked',
          content: '定稿前最后一条建议',
          isResolved: false,
          authorId: 'user-editor',
          authorName: '张编辑',
          authorAvatar: null,
          replies: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }}
        isEditorReadOnly={true}
        canComment={true}
        canResolve={true}
        canDelete={false}
        replyText=""
        onChangeReplyText={() => {}}
        onAddReply={() => {}}
        onToggleResolve={() => {}}
        onDelete={() => {}}
        onClose={() => {}}
      />,
    );
    expect(html).toContain('回复批注...');
    expect(html).toContain('标记已解决');
    expect(html).not.toContain('>删除<');
  });

  it('renders LeftSidebar as an overlay dialog drawer on mobile viewports without inline flex width squeezing', () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({
        matches: true,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });

    const html = renderToStaticMarkup(
      <TooltipProvider>
        <LeftSidebar
          isOpen={true}
          sidebarWidth={260}
          isResizing={false}
          activeWorkspace={{
            id: 'ws-1',
            name: '研发团队',
            slug: 'dev',
            icon: null,
            role: UserRole.OWNER,
            ownerId: 'u-1',
            createdAt: new Date().toISOString(),
          }}
          allWorkspaces={[]}
          wsDropdownOpen={false}
          selectedDocId=""
          isCreatingDoc={false}
          isFocusMode={false}
          favorites={[]}
          tags={[]}
          selectedTagFilter=""
          treeData={[]}
          filteredDocs={[]}
          trashCount={0}
          currentUser={{ id: 'u-1', name: '张工', color: '#B8422C' }}
          onCloseSidebar={() => {}}
          onToggleWsDropdown={() => {}}
          onSelectWorkspace={() => {}}
          onOpenNewWorkspace={() => {}}
          onOpenSettings={() => {}}
          onNavigateHome={() => {}}
          onOpenSearch={() => {}}
          onToggleFocusMode={() => {}}
          onSelectTagFilter={() => {}}
          onSelectDoc={() => {}}
          onAddDoc={() => {}}
          onMoveDoc={() => {}}
          onRenameDoc={async () => true}
          onDeleteDoc={() => {}}
          onToggleFavorite={() => {}}
          onToggleLock={() => {}}
          onToggleRestricted={() => {}}
          onOpenTrash={() => {}}
          onLogout={() => {}}
          onSplitterMouseDown={() => {}}
          onResetSidebarWidth={() => {}}
        />
      </TooltipProvider>,
    );

    expect(html).toContain('id="noter-left-sidebar"');
    expect(html).toContain('data-open="true"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('sn-sidebar-drawer');
    expect(html).toContain('sn-sidebar-backdrop');
    expect(html).toContain('--sn-sidebar-width:260px');
    expect(html).not.toContain('style="width:260px"');
  });
});
