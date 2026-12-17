import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DocumentMetaBar, type DocumentMetaBarProps } from '../src/components/Editor/DocumentMetaBar';
import { resolveDocumentCreatorName } from '../src/components/Editor/documentProvenance';

const props: DocumentMetaBarProps = {
  docEmoji: 'emblem:layers',
  coverGradient: null,
  localTitle: '联调诊断记录',
  isEditorReadOnly: true,
  charCount: 400,
  isConnected: true,
  isSynced: true,
  lockState: { docId: 'doc-1', isLocked: false, lockedBy: null, lockedByName: null, lockedAt: null, lockReason: null },
  canUnlock: false,
  workspaceTags: [],
  attachedTagIds: [],
  workspaceId: 'space-ops',
  workspaceName: '联调空间',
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

describe('document provenance and reminder presentation', () => {
  it('only resolves the actual creator id in the authorized workspace roster', () => {
    const roster = [{ userId: 'viewer', username: '当前读者' }, { userId: 'maker', username: '原始创建者' }];
    expect(resolveDocumentCreatorName('maker', roster)).toBe('原始创建者');
    expect(resolveDocumentCreatorName('unlisted-author', roster)).toBeUndefined();
    expect(resolveDocumentCreatorName(null, roster)).toBeUndefined();
    expect(resolveDocumentCreatorName('maker', [{ userId: 'maker', username: '   ' }])).toBeUndefined();
  });

  it('displays the attributed creator without rendering a missing reminder as an empty field', () => {
    const html = renderToStaticMarkup(<DocumentMetaBar {...props} ownerName="真实创建者" reviewAt={null} />);
    expect(html).toContain('创建者');
    expect(html).toContain('真实创建者');
    expect(html).not.toContain('文档复审提醒');
    expect(html).not.toContain('未设定');
  });

  it('uses the persisted document reminder, not the lock fallback, when the detail provides a value', () => {
    const lockState = { ...props.lockState, reviewAt: '2050-04-02T23:59:59.000Z' };
    const displayed = renderToStaticMarkup(<DocumentMetaBar {...props} lockState={lockState} reviewAt="2051-05-03T23:59:59.000Z" />);
    expect(displayed).toContain('文档复审提醒');
    expect(displayed).toContain('2051-05-03');
    expect(displayed).not.toContain('2050-04-02');
    const cleared = renderToStaticMarkup(<DocumentMetaBar {...props} lockState={lockState} reviewAt={null} />);
    expect(cleared).not.toContain('文档复审提醒');
    expect(cleared).not.toContain('未记录');
  });

  it('preserves the actual set reminder action for an editor without inventing a date', () => {
    const html = renderToStaticMarkup(<DocumentMetaBar {...props} isEditorReadOnly={false} onUpdateReviewAt={() => {}} />);
    expect(html).toContain('文档复审提醒');
    expect(html).toContain('设置提醒');
    expect(html).not.toContain('<time');
  });
});
