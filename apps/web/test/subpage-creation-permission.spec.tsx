import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocPermission } from '@syncnote/shared';
import { SubpageGallery } from '../src/components/Editor/SubpageGallery';
import { DocumentOutline } from '../src/components/Outline/DocumentOutline';
import { kbStore, type ExtendedDocNode } from '../src/services/knowledgeBaseStore';

const base: ExtendedDocNode = {
  id: 'parent',
  parentId: null,
  title: '实验父页',
  workspaceId: 'space',
  treePath: '/parent/',
  rank: 'A',
  isRestricted: true,
  isLocked: false,
  lockedBy: null,
  createdAt: '2026-12-16T08:00:00.000Z',
  updatedAt: '2026-12-16T08:00:00.000Z',
};
const child: ExtendedDocNode = { ...base, id: 'child', parentId: base.id, title: '已存在的授权子页', treePath: '/parent/child/' };

function withChildren() {
  vi.spyOn(kbStore, 'findDoc').mockImplementation(id =>
    id === base.id ? { ...base, children: [child] } : id === child.id ? child : null);
}

afterEach(() => { vi.restoreAllMocks(); });

describe('child creation is a separate workspace permission', () => {
  it('keeps child links while an ACL editor without workspace creation cannot add or apply templates', () => {
    withChildren();
    const gallery = renderToStaticMarkup(
      <SubpageGallery docId={base.id} canCreateSubpages={false} onOpenTemplates={() => {}} />,
    );
    expect(gallery).toContain('已存在的授权子页');
    expect(gallery).not.toMatch(/新建子章节|模板新建/);

    const writer = renderToStaticMarkup(
      <SubpageGallery docId={base.id} canCreateSubpages onOpenTemplates={() => {}} />,
    );
    expect(writer).toContain('新建子章节');
    expect(writer).toContain('模板新建');
    expect(writer).not.toMatch(/新建下级子章节|从模板新建子章节/);

    const lineage = renderToStaticMarkup(
      <DocumentOutline docId={base.id} editor={null} isOpen activeTab="info"
        effectivePermission={DocPermission.EDIT} canEdit canCreateSubpages={false} onCreateSubpage={() => {}} />,
    );
    expect(lineage).toContain('已存在的授权子页');
    expect(lineage).toContain('协同编辑');
    expect(lineage).not.toContain('新建子页面');
  });

  it('hides the empty child-directory footer completely even when creation is permitted', () => {
    vi.spyOn(kbStore, 'findDoc').mockImplementation(id => id === base.id ? base : null);
    expect(renderToStaticMarkup(
      <SubpageGallery docId={base.id} canCreateSubpages={false} onOpenTemplates={() => {}} />,
    )).toBe('');

    expect(renderToStaticMarkup(
      <SubpageGallery docId={base.id} canCreateSubpages onOpenTemplates={() => {}} />,
    )).toBe('');
  });

  it('requires a writable unlocked parent independently of workspace creation eligibility', () => {
    withChildren();
    const common = { docId: base.id, editor: null, isOpen: true, activeTab: 'info' as const, canEdit: true, canCreateSubpages: true };
    const read = renderToStaticMarkup(<DocumentOutline {...common} effectivePermission={DocPermission.READ} />);
    const frozen = renderToStaticMarkup(<DocumentOutline {...common} isLocked effectivePermission={DocPermission.EDIT} />);
    const writable = renderToStaticMarkup(<DocumentOutline {...common} effectivePermission={DocPermission.EDIT} />);
    expect(read).not.toContain('新建子页面');
    expect(frozen).not.toContain('新建子页面');
    expect(writable).toContain('新建子页面');
  });

  it('does not remove discussion or snapshots from a document editor without child creation', () => {
    withChildren();
    const common = { docId: base.id, editor: null, isOpen: true, canEdit: true, canComment: true,
      canViewHistory: true, canCreateSnapshot: true, canCreateSubpages: false, effectivePermission: DocPermission.EDIT };
    const comments = renderToStaticMarkup(<DocumentOutline {...common} activeTab="comments" />);
    const history = renderToStaticMarkup(<DocumentOutline {...common} activeTab="history" />);
    expect(comments).toContain('本页批注');
    expect(comments).toContain('在正文划选文字并点击「批注」，即可添加锚点批注。');
    expect(comments).not.toContain('发布讨论');
    expect(history).toContain('打点里程碑');
    expect(history).not.toContain('disabled=""');
  });
});
