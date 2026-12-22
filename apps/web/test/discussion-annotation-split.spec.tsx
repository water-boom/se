import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DocPermission, type CommentDto } from '@syncnote/shared';
import { DocumentOutline } from '../src/components/Outline/DocumentOutline';
import { DocumentQASection } from '../src/components/Editor/DocumentQASection';
import { splitDocumentAndAnchoredComments } from '../src/components/Editor/commentHelpers';
import { kbStore } from '../src/services/knowledgeBaseStore';

const baseComment = {
  docId: 'doc-split',
  parentId: null,
  isResolved: false,
  authorId: 'u1',
  authorName: '张三',
  authorAvatar: null,
  replies: [],
  createdAt: '2026-12-18T10:00:00.000Z',
  updatedAt: '2026-12-18T10:00:00.000Z',
};

const comments: CommentDto[] = [
  {
    ...baseComment,
    id: 'doc-discussion',
    anchorMarkId: null,
    content: '文档级提问：这版范围是否包含移动端？',
  },
  {
    ...baseComment,
    id: 'anchored-1',
    anchorMarkId: 'mark-1',
    content: '> 引用段落\n\n锚点批注：这里的数据口径需要确认',
  },
  {
    ...baseComment,
    id: 'reply-to-anchor',
    parentId: 'anchored-1',
    anchorMarkId: null,
    content: '锚点批注的回复',
  },
  {
    ...baseComment,
    id: 'anchored-resolved',
    anchorMarkId: 'mark-2',
    content: '已解决的锚点批注',
    isResolved: true,
  },
];

afterEach(() => {
  delete (kbStore as any).comments['doc-split'];
});

describe('Document-level discussion vs Word-style anchored annotations', () => {
  it('splits top-level comments by anchorMarkId and ignores replies', () => {
    const { documentComments, anchoredComments } = splitDocumentAndAnchoredComments(comments);
    expect(documentComments.map((c) => c.id)).toEqual(['doc-discussion']);
    expect(anchoredComments.map((c) => c.id)).toEqual(['anchored-1', 'anchored-resolved']);
  });

  it('renders unanchored document discussion in the bottom DocumentQASection', () => {
    const { documentComments } = splitDocumentAndAnchoredComments(comments);
    const html = renderToStaticMarkup(
      <DocumentQASection
        docId="doc-split"
        comments={documentComments}
        effectivePermission={DocPermission.EDIT}
        currentUserId="u2"
        canComment
        onCreateComment={async () => {}}
        onAddReply={async () => {}}
        onToggleResolve={async () => {}}
        onDeleteComment={async () => {}}
      />,
    );
    expect(html).toContain('文档问答与讨论');
    expect(html).toContain('文档级提问：这版范围是否包含移动端？');
    expect(html).toContain('发布讨论');
    expect(html).not.toContain('锚点批注：这里的数据口径需要确认');
  });

  it('shows only anchored annotations and anchored-only badge count in the 批注 inspector', () => {
    (kbStore as any).comments['doc-split'] = comments;
    const html = renderToStaticMarkup(
      <DocumentOutline
        editor={null}
        isOpen
        docId="doc-split"
        docTitle="批注拆分验证页"
        canEdit={false}
        canComment={false}
        effectivePermission={DocPermission.READ}
        canViewHistory={false}
        activeTab="comments"
      />,
    );
    expect(html).toContain('本页批注');
    expect(html).toContain('锚点批注：这里的数据口径需要确认');
    expect(html).toContain('已解决的锚点批注');
    expect(html).toContain('(1)');
    expect(html).not.toContain('文档级提问：这版范围是否包含移动端？');
    expect(html).not.toContain('发布讨论');
    expect(html).not.toContain('锚点批注的回复');
  });

  it('renders an embedded blank-slate hint instead of an unanchored composer', () => {
    const html = renderToStaticMarkup(
      <DocumentQASection
        docId="doc-split"
        comments={[]}
        effectivePermission={DocPermission.EDIT}
        currentUserId="u1"
        canComment
        embedded
        onCreateComment={async () => {}}
        onAddReply={async () => {}}
        onToggleResolve={async () => {}}
        onDeleteComment={async () => {}}
      />,
    );
    expect(html).toContain('在正文划选文字并点击「批注」，即可添加锚点批注。');
    expect(html).not.toContain('<textarea');
    expect(html).not.toContain('发布讨论');
  });
});
