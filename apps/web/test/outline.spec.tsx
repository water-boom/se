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
      expect(html).toContain('检索大纲章节...');
      expect(html).toContain('暂无大纲内容');
    });

    it('renders mock headings with badges and titles', () => {
      // Mock minimal editor state
      const mockEditor: any = {
        state: {
          doc: {
            textContent: '测试文档正文内容，共计若干字。',
            descendants: (callback: any) => {
              callback({ type: { name: 'heading' }, attrs: { level: 1 }, textContent: '引言与背景' }, 0);
              callback({ type: { name: 'heading' }, attrs: { level: 2 }, textContent: '技术路线选型' }, 20);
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
      expect(html).not.toContain('aria-label="本页目录"');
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

    it('allows commenting and renders thread replies on read-only or locked docs when canComment is true', () => {
      const docId = 'doc-outline-comment-test';
      (kbStore as any).comments[docId] = [
        {
          id: 'c-other',
          docId,
          parentId: null,
          anchorMarkId: null,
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
          anchorMarkId: null,
          content: '我自己的建议',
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
            isLocked={true}
            canEdit={false}
            canComment={true}
            effectivePermission={DocPermission.READ}
            currentUserId="user-viewer"
            canViewHistory={false}
            activeTab="comments"
          />,
        );
        expect(viewerHtml).toContain('发布批注');
        expect(viewerHtml).toContain('已确认，等待定稿解锁');
        expect(viewerHtml).toContain('回复');
        // Viewer can resolve/delete their own comment, while other authors' resolve/delete are omitted
        expect(viewerHtml.match(/标记解决/g)).toHaveLength(1);
        expect(viewerHtml.match(/aria-label="删除批注"/g)).toHaveLength(1);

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
        expect(noCommentHtml).not.toContain('发布批注');
      } finally {
        delete (kbStore as any).comments[docId];
      }
    });
  });
});
