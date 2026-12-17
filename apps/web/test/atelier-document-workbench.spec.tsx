import { renderToStaticMarkup } from 'react-dom/server';
import type { Editor } from '@tiptap/react';
import { describe, expect, it } from 'vitest';
import { DocumentMetaBar, type DocumentMetaBarProps } from '../src/components/Editor/DocumentMetaBar';
import { FormattingToolbar } from '../src/components/Editor/FormattingToolbar';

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
});
