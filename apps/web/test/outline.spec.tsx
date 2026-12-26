import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DocPermission } from '@syncnote/shared';
import {
  extractOutlineHeadings,
  filterOutlineHeadings,
  calculateReadingProgress,
  DocumentOutline,
  OutlineHeading,
} from '../src/components/Outline/DocumentOutline';
import { kbStore } from '../src/services/knowledgeBaseStore';

describe('DocumentOutline System Unit Tests', () => {
  describe('extractOutlineHeadings', () => {
    it('returns empty array when doc is null or missing descendants method', () => {
      expect(extractOutlineHeadings(null)).toEqual([]);
      expect(extractOutlineHeadings(undefined)).toEqual([]);
      expect(extractOutlineHeadings({})).toEqual([]);
    });

    it('extracts H1, H2, and H3 headings with correct levels and text', () => {
      const mockDoc = {
        descendants: (callback: (node: any, pos: number) => void) => {
          callback({ type: { name: 'heading' }, attrs: { level: 1 }, textContent: '系统架构概览' }, 0);
          callback({ type: { name: 'paragraph' }, textContent: '正文段落说明' }, 10);
          callback({ type: { name: 'heading' }, attrs: { level: 2 }, textContent: '数据库设计基准' }, 25);
          callback({ type: { name: 'heading' }, attrs: { level: 3 }, textContent: '物理基表规格' }, 40);
          callback({ type: { name: 'codeBlock' }, textContent: 'console.log("hello");' }, 60);
          callback({ type: { name: 'heading' }, attrs: { level: 1 }, textContent: '核心算法实现' }, 90);
        },
      };

      const headings = extractOutlineHeadings(mockDoc);
      expect(headings).toHaveLength(4);
      expect(headings[0]).toEqual({
        id: 'heading-0',
        level: 1,
        text: '系统架构概览',
        pos: 0,
      });
      expect(headings[1]).toEqual({
        id: 'heading-25',
        level: 2,
        text: '数据库设计基准',
        pos: 25,
      });
      expect(headings[2]).toEqual({
        id: 'heading-40',
        level: 3,
        text: '物理基表规格',
        pos: 40,
      });
      expect(headings[3]).toEqual({
        id: 'heading-90',
        level: 1,
        text: '核心算法实现',
        pos: 90,
      });
    });

    it('skips empty or whitespace-only heading nodes', () => {
      const mockDoc = {
        descendants: (callback: (node: any, pos: number) => void) => {
          callback({ type: { name: 'heading' }, attrs: { level: 1 }, textContent: '  ' }, 0);
          callback({ type: { name: 'heading' }, attrs: { level: 2 }, textContent: '有效标题' }, 15);
          callback({ type: { name: 'heading' }, attrs: { level: 3 }, textContent: '' }, 30);
        },
      };

      const headings = extractOutlineHeadings(mockDoc);
      expect(headings).toHaveLength(1);
      expect(headings[0].text).toBe('有效标题');
      expect(headings[0].level).toBe(2);
    });

    it('defaults level to 1 if node.attrs.level is missing', () => {
      const mockDoc = {
        descendants: (callback: (node: any, pos: number) => void) => {
          callback({ type: { name: 'heading' }, textContent: '缺省层级标题' }, 5);
        },
      };

      const headings = extractOutlineHeadings(mockDoc);
      expect(headings).toHaveLength(1);
      expect(headings[0].level).toBe(1);
    });
  });

  describe('filterOutlineHeadings', () => {
    const sampleHeadings: OutlineHeading[] = [
      { id: 'h-1', level: 1, text: 'Getting Started Guide', pos: 0 },
      { id: 'h-2', level: 2, text: 'Installation Instructions', pos: 30 },
      { id: 'h-3', level: 3, text: 'Docker Prerequisites', pos: 60 },
      { id: 'h-4', level: 1, text: 'Architecture & LexoRank', pos: 100 },
      { id: 'h-5', level: 2, text: '中文大纲章节测试', pos: 150 },
    ];

    it('returns all headings when search query is empty or whitespace', () => {
      expect(filterOutlineHeadings(sampleHeadings, '')).toEqual(sampleHeadings);
      expect(filterOutlineHeadings(sampleHeadings, '   ')).toEqual(sampleHeadings);
    });

    it('filters headings case-insensitively', () => {
      const result = filterOutlineHeadings(sampleHeadings, 'guide');
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('h-1');

      const dockerResult = filterOutlineHeadings(sampleHeadings, 'DOCKER');
      expect(dockerResult).toHaveLength(1);
      expect(dockerResult[0].id).toBe('h-3');
    });

    it('filters Chinese heading titles accurately', () => {
      const result = filterOutlineHeadings(sampleHeadings, '大纲');
      expect(result).toHaveLength(1);
      expect(result[0].text).toBe('中文大纲章节测试');
    });

    it('returns empty array when query has no matches', () => {
      const result = filterOutlineHeadings(sampleHeadings, 'nonexistent query 12345');
      expect(result).toEqual([]);
    });
  });

  describe('calculateReadingProgress', () => {
    it('returns 0 when scrollTop is 0', () => {
      expect(calculateReadingProgress(0, 2000, 1000)).toBe(0);
    });

    it('returns 50 when scrolled halfway', () => {
      // maxScroll = 2000 - 1000 = 1000. scrollTop = 500 => 50%
      expect(calculateReadingProgress(500, 2000, 1000)).toBe(50);
    });

    it('returns 100 when scrolled to the bottom', () => {
      expect(calculateReadingProgress(1000, 2000, 1000)).toBe(100);
    });

    it('reports no progress for non-scrollable documents', () => {
      expect(calculateReadingProgress(0, 500, 800)).toBeNull();
      expect(calculateReadingProgress(0, 800, 800)).toBeNull();
      expect(calculateReadingProgress(0, 801, 800)).toBeNull();
    });

    it('clamps between 0 and 100 when values are out of bounds', () => {
      expect(calculateReadingProgress(-50, 2000, 1000)).toBe(0);
      expect(calculateReadingProgress(1500, 2000, 1000)).toBe(100);
    });
  });

  describe('DocumentOutline Component Rendering', () => {
    it('renders nothing when isOpen is false', () => {
      const html = renderToStaticMarkup(<DocumentOutline editor={null} isOpen={false} />);
      expect(html).toBe('');
    });

    it('renders a standalone inspector quick-entry at the edge when there are no headings', () => {
      const html = renderToStaticMarkup(
        <DocumentOutline editor={null} isOpen={false} onOpen={() => {}} />,
      );
      expect(html).toContain('data-testid="floating-outline-minimap"');
      expect(html).toContain('aria-label="展开完整检查器"');
      expect(html).not.toContain('sn-minimap-ticks');
      expect(html).not.toContain('sn-minimap-preview');
    });

    it('renders page navigation from actual headings when the inspector is closed', () => {
      const mockEditor: any = {
        state: {
          doc: {
            textContent: '测试文档正文内容',
            descendants: (callback: any) => {
              callback({ type: { name: 'heading' }, attrs: { level: 1 }, textContent: '总览' }, 0);
              callback({ type: { name: 'heading' }, attrs: { level: 2 }, textContent: '细节' }, 10);
            },
          },
        },
        on: () => {},
        off: () => {},
      };

      const html = renderToStaticMarkup(<DocumentOutline editor={mockEditor} isOpen={false} />);
      expect(html).toContain('aria-label="本页目录"');
      expect(html).not.toContain('role="progressbar"');
      expect(html).toContain('总览');
    });

    it('renders the inspector without a duplicate page navigation', () => {
      const html = renderToStaticMarkup(<DocumentOutline editor={null} isOpen={true} />);
      expect(html).toContain('role="navigation"');
      expect(html).toContain('aria-label="文档大纲导航"');
      expect(html).toContain('文档大纲');
      expect(html).not.toContain('aria-label="本页目录"');
      expect(html).not.toContain('aria-label="检索大纲章节"');
      expect(html).toContain('暂无大纲内容');
    });

    it('lists all three headings in a compact outline without search or collapse controls', () => {
      // Mock minimal editor state
      const mockEditor: any = {
        state: {
          doc: {
            textContent: '测试文档正文内容，共计若干字。',
            descendants: (callback: any) => {
              callback({ type: { name: 'heading' }, attrs: { level: 1 }, textContent: '引言与背景' }, 0);
              callback({ type: { name: 'heading' }, attrs: { level: 2 }, textContent: '技术路线选型' }, 20);
              callback({ type: { name: 'heading' }, attrs: { level: 3 }, textContent: '范围与例外' }, 40);
            },
          },
        },
        on: () => {},
        off: () => {},
      };

      const html = renderToStaticMarkup(<DocumentOutline editor={mockEditor} isOpen={true} />);
      expect(html).toContain('引言与背景');
      expect(html).toContain('技术路线选型');
      expect(html).toContain('H1');
      expect(html).toContain('H2');
      expect(html).toContain('H3');
      expect(html).toContain('范围与例外');
      expect(html).toContain('3 节');
      expect(html).not.toContain('aria-label="检索大纲章节"');
      expect(html).not.toContain('aria-label="本页目录"');
      expect(html).not.toContain('折叠全部子章节');
      expect(html).not.toContain('aria-label="折叠 技术路线选型"');
    });

    it('renders fold controls only for H2s that actually contain H3s in that section', () => {
      const editor = {
        state: {
          doc: {
            textContent: '章节与子章节的测试正文',
            descendants: (callback: (node: unknown, pos: number) => void) => {
              const headings: [number, string][] = [
                [2, '有子章节'],
                [3, '实际子章节'],
                [2, '没有子章节'],
                [1, '下一部分'],
                [3, '孤立三级标题'],
              ];
              headings.forEach(([level, textContent], i) =>
                callback({ type: { name: 'heading' }, attrs: { level }, textContent }, i * 12),
              );
            },
          },
        },
      } as unknown as NonNullable<React.ComponentProps<typeof DocumentOutline>['editor']>;

      const html = renderToStaticMarkup(<DocumentOutline editor={editor} isOpen={true} />);
      expect(html).toContain('aria-label="检索大纲章节"');
      expect(html).toContain('aria-label="折叠全部子章节"');
      expect(html).toContain('aria-label="折叠 有子章节" aria-expanded="true"');
      expect(html).not.toContain('aria-label="折叠 没有子章节"');
      expect(html).toContain('孤立三级标题');
    });

    it('renders unified inspector tabs and isolates history tab when canViewHistory is false', () => {
      const fullHtml = renderToStaticMarkup(
        <DocumentOutline editor={null} isOpen={true} canViewHistory={true} activeTab="history" />,
      );
      expect(fullHtml).toContain('当前工作态 (HEAD)');
      expect(fullHtml).toContain('打点里程碑');

      const viewerHtml = renderToStaticMarkup(
        <DocumentOutline editor={null} isOpen={true} canViewHistory={false} activeTab="history" />,
      );
      expect(viewerHtml).not.toContain('当前工作态 (HEAD)');

      const infoHtml = renderToStaticMarkup(
        <DocumentOutline editor={null} isOpen={true} activeTab="info" />,
      );
      expect(infoHtml).toContain('文稿从属索引');
      expect(infoHtml).toContain('下级子文稿');
    });

    it('allows creating a snapshot from reading mode only when capability remains available', () => {
      const history = {
        editor: null,
        isOpen: true,
        docId: 'doc',
        effectivePermission: DocPermission.EDIT,
        activeTab: 'history',
        canEdit: false,
        canViewHistory: true,
      } as const;
      const snapshotButton = (html: string) =>
        html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g)?.find((button) => button.includes('<span>打点里程碑</span>'));
      const reading = renderToStaticMarkup(<DocumentOutline {...history} canCreateSnapshot />);
      expect(snapshotButton(reading)).toBeDefined();
      expect(snapshotButton(reading)).not.toMatch(/\sdisabled=""/);
      for (const extra of [{ canCreateSnapshot: false }, { canCreateSnapshot: true, isLocked: true }]) {
        const unavailable = renderToStaticMarkup(<DocumentOutline {...history} {...extra} />);
        expect(snapshotButton(unavailable)).toMatch(/\sdisabled=""/);
      }
      const reader = renderToStaticMarkup(
        <DocumentOutline {...history} canViewHistory={false} canCreateSnapshot effectivePermission={DocPermission.READ} />,
      );
      expect(snapshotButton(reader)).toBeUndefined();
    });

    it.each([
      [DocPermission.EDIT, true, false, '协同编辑'],
      [DocPermission.EDIT, false, false, '阅读模式'],
      [DocPermission.READ, false, false, '只读访问'],
      [DocPermission.EDIT, false, true, '已定稿锁定'],
    ] as const)('reflects the actual document mode in info: %s/%s/%s', (permission, editing, locked, label) => {
      const html = renderToStaticMarkup(
        <DocumentOutline editor={null} isOpen isLocked={locked} canEdit={editing} effectivePermission={permission} activeTab="info" />,
      );
      expect(html).toContain(label);
      expect(html).not.toContain('协同可编辑');
    });

    it('allows annotating and renders anchored comment threads on read-only or locked docs when canComment is true', () => {
      const docId = 'doc-outline-comment-test';
      (kbStore as any).comments[docId] = [
        {
          id: 'c-other',
          docId,
          parentId: null,
          anchorMarkId: 'm-other',
          content: '他人的批注',
          isResolved: false,
          authorId: 'user-other',
          authorName: '王编辑',
          authorAvatar: null,
          replies: [
            {
              id: 'r-1',
              docId,
              parentId: 'c-other',
              anchorMarkId: null,
              content: '已确认，等待定稿解锁',
              isResolved: false,
              authorId: 'user-viewer',
              authorName: '李只读',
              authorAvatar: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'c-mine',
          docId,
          parentId: null,
          anchorMarkId: 'm-mine',
          content: '我自己的建议',
          isResolved: false,
          authorId: 'user-viewer',
          authorName: '李只读',
          authorAvatar: null,
          replies: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'c-discussion',
          docId,
          parentId: null,
          anchorMarkId: null,
          content: '文末文档讨论不应出现在批注面板',
          isResolved: false,
          authorId: 'user-viewer',
          authorName: '李只读',
          authorAvatar: null,
          replies: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ];

      try {
        const viewerHtml = renderToStaticMarkup(
          <DocumentOutline
            editor={null}
            isOpen={true}
            docId={docId}
            docTitle="新生报到演练回归卡"
            isLocked={true}
            canEdit={false}
            canComment={true}
            effectivePermission={DocPermission.READ}
            currentUserId="user-viewer"
            canViewHistory={false}
            activeTab="comments"
          />,
        );
        expect(viewerHtml).toContain('本页批注');
        expect(viewerHtml).toContain('>本页批注</h2>');
        expect(viewerHtml).toContain('title="新生报到演练回归卡">新生报到演练回归卡');
        expect(viewerHtml).toContain('已确认，等待定稿解锁');
        expect(viewerHtml).toContain('回复');
        expect(viewerHtml).toContain('定位到正文');
        expect(viewerHtml).not.toContain('发布讨论');
        expect(viewerHtml).toContain('在正文划选文字并点击「批注」，即可添加锚点批注。');
        // Unanchored document discussion stays in the bottom document QA section.
        expect(viewerHtml).not.toContain('文末文档讨论不应出现在批注面板');
        // Viewer can resolve/delete their own comment, while other authors' resolve/delete are omitted
        expect(viewerHtml.match(/标记解决/g)).toHaveLength(1);
        expect(viewerHtml.match(/aria-label="删除批注"/g)).toHaveLength(1);

        const quoteHtml = renderToStaticMarkup(
          <DocumentOutline
            editor={null}
            isOpen={true}
            docId={docId}
            canEdit={true}
            canComment={true}
            pendingQuote="引用正文"
            onCreateCommentWithMark={async () => {}}
            activeTab="comments"
          />,
        );
        expect(quoteHtml).toContain('发布批注');
        expect(quoteHtml).not.toContain('发布讨论');

        const readOnlyQuoteHtml = renderToStaticMarkup(
          <DocumentOutline
            editor={null}
            isOpen={true}
            docId={docId}
            canEdit={false}
            canComment={true}
            pendingQuote="引用正文"
            activeTab="comments"
          />,
        );
        expect(readOnlyQuoteHtml).not.toContain('发布批注');
        expect(readOnlyQuoteHtml).not.toContain('发布讨论');
        expect(readOnlyQuoteHtml).toContain('当前文档不可编辑或已定稿锁定，无法添加锚点批注。');

        const noCommentHtml = renderToStaticMarkup(
          <DocumentOutline
            editor={null}
            isOpen={true}
            docId={docId}
            canEdit={false}
            canComment={false}
            activeTab="comments"
          />,
        );
        expect(noCommentHtml).not.toContain('发布讨论');
        expect(noCommentHtml).not.toContain('发布批注');
        expect(noCommentHtml).not.toContain('即可添加锚点批注');
      } finally {
        delete (kbStore as any).comments[docId];
      }
    });
  });
});
