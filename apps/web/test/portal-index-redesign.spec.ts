import { describe, expect, it } from 'vitest';
import { computeKnowledgeHealth } from '../src/components/Dashboard/dashboardInsights';
import { filterPortalIndex, formatIndexDate } from '../src/components/Dashboard/portalIndex';
import { summarizeTemplateContent } from '../src/components/Modals/TemplatePickerModal';
import type { ExtendedDocNode } from '../src/services/knowledgeBaseStore';
import type { KnowledgeReviewProjection } from '../src/services/knowledgeReview';

function page(id: string, patch: Partial<ExtendedDocNode> = {}): ExtendedDocNode {
  return {
    id,
    workspaceId: 'department',
    parentId: null,
    treePath: `/${id}/`,
    title: id,
    rank: '0|abcdef',
    isRestricted: false,
    isLocked: false,
    lockedBy: null,
    createdAt: '2026-12-01T15:00:00.000Z',
    updatedAt: '2026-12-01T15:00:00.000Z',
    ...patch,
  };
}

const DATA = [
  page('手册', { isLocked: true, lockedBy: 'owner', tags: ['manual'] }),
  page('运行手记', {
    parentId: '手册',
    treePath: '/手册/运行手记/',
    updatedAt: '2026-12-08T00:00:00.000Z',
    tags: ['manual'],
  }),
  page('使用规范', { isLocked: true, lockedBy: 'owner', tags: ['operations'] }),
  page('核验未知页'),
];
const REVIEW = new Map<string, KnowledgeReviewProjection>([
  ['手册', { status: 'UNVERIFIED' }],
  ['运行手记', { status: 'VERIFIED', expiresAt: '2027-03-01T00:00:00.000Z' }],
  ['使用规范', { status: 'NEEDS_REVIEW', reason: 'CONTENT_CHANGED' }],
]);
const HEALTH = computeKnowledgeHealth(DATA, 30, Date.parse('2026-12-16T12:00:00.000Z'), REVIEW);
const settings = {
  docs: DATA,
  health: HEALTH,
  view: 'all' as const,
  status: '' as const,
  tagId: '',
  favorites: [],
};

describe('knowledge portal index', () => {
  it('keeps parent/child order in the full tree and uses a different order for updates', () => {
    expect(filterPortalIndex(settings).map((row) => row.id)).toEqual([
      '手册',
      '运行手记',
      '使用规范',
      '核验未知页',
    ]);
    expect(filterPortalIndex({ ...settings, view: 'recent' })[0].id).toBe('运行手记');
  });

  it('does not confuse lock, unverified, unavailable, and changed review', () => {
    expect(filterPortalIndex({ ...settings, view: 'verified' }).map((row) => row.id)).toEqual(['运行手记']);
    expect(
      filterPortalIndex({ ...settings, view: 'needsReview', status: 'locked' }).map((row) => row.id),
    ).toEqual(['使用规范']);
    expect(filterPortalIndex({ ...settings, status: 'unverified' }).map((row) => row.id)).toEqual(['手册']);
    expect(
      filterPortalIndex({ ...settings, status: 'locked', tagId: 'manual' }).map((row) => row.id),
    ).toEqual(['手册']);
  });

  it('keeps personal ordering and cannot surface obsolete/inaccessible favorites', () => {
    expect(
      filterPortalIndex({
        ...settings,
        view: 'favorites',
        favorites: ['使用规范', '其他空间的页', '手册', '使用规范'],
      }).map((row) => row.id),
    ).toEqual(['使用规范', '手册']);
    expect(formatIndexDate('')).toBe('');
    expect(formatIndexDate('2026-12-03T12:00:00.000Z', true)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('template content preview', () => {
  it('derives the preview from actual headings and paragraphs, not the template name', () => {
    const result = summarizeTemplateContent({
      type: 'doc',
      content: [
        {
          type: 'heading',
          content: [
            { type: 'text', text: '做什么' },
            { type: 'text', text: '、谁负责' },
          ],
        },
        {
          type: 'blockquote',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: '开始前填写登记编号' }] }],
        },
        { type: 'heading', content: [{ type: 'text', text: '验收与签字' }] },
      ],
    });
    expect(result).toEqual({ headings: ['做什么、谁负责', '验收与签字'], lead: '开始前填写登记编号' });
    expect(summarizeTemplateContent()).toEqual({ headings: [], lead: '' });
  });
});
