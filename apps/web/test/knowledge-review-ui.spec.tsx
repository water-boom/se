import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UserRole } from '@syncnote/shared';
import { ApiClient, apiClient } from '../src/services/apiClient';
import { type ExtendedDocNode, kbStore } from '../src/services/knowledgeBaseStore';
import type { KnowledgeReviewProjection } from '../src/services/knowledgeReview';
import { WorkspaceDashboard } from '../src/components/Dashboard/WorkspaceDashboard';
import { computeKnowledgeHealth } from '../src/components/Dashboard/dashboardInsights';
import { KnowledgeReviewBadge } from '../src/components/KnowledgeReview/KnowledgeReviewBadge';
import { resolveKnowledgeReviewStatus } from '../src/components/KnowledgeReview/knowledgeReviewStatus';
import { readKnowledgeReviewIndex } from '../src/components/KnowledgeReview/useKnowledgeReviewIndex';
import { executeMultiFilterSearch } from '../src/components/Modals/SearchModal';
import { matchesLocalSearchFilters, resolveSearchDateWindow } from '../src/components/Modals/searchFilters';
import { TooltipProvider } from '../src/components/ui';

const NOW = Date.parse('2026-12-16T11:00:00.000Z');
const makeDoc = (id: string, options: Partial<ExtendedDocNode> = {}): ExtendedDocNode => ({
  id,
  title: id,
  workspaceId: 'workspace',
  rank: 'a',
  treePath: `/${id}`,
  parentId: null,
  isRestricted: false,
  isLocked: false,
  lockedBy: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  ...options,
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('reader knowledge review', () => {
  it('separates a freeze from a current review and never treats a missing projection as verified', () => {
    const docs = [
      makeDoc('frozen-unverified', { isLocked: true }),
      makeDoc('valid-unlocked'),
      makeDoc('old-frozen', { isLocked: true }),
      makeDoc('changed', { isLocked: true }),
      makeDoc('missing', { isLocked: true }),
      makeDoc('legacy-due', { isLocked: true, reviewAt: '2026-12-01T00:00:00Z' }),
    ];
    const reviews = new Map<string, KnowledgeReviewProjection>([
      ['frozen-unverified', { status: 'UNVERIFIED' }],
      ['valid-unlocked', { status: 'VERIFIED', expiresAt: '2027-01-01T00:00:00Z' }],
      ['old-frozen', { status: 'VERIFIED', expiresAt: new Date(NOW).toISOString() }],
      ['changed', { status: 'NEEDS_REVIEW', reason: 'CONTENT_CHANGED' }],
    ]);
    const health = computeKnowledgeHealth(docs, 30, NOW, reviews);

    expect(health.lockedCount).toBe(5);
    expect(health.verifiedDocs.map(({ id }) => id)).toEqual(['valid-unlocked']);
    expect([...health.reviewStatusByDocId.values()]).toEqual([
      'UNVERIFIED', 'VERIFIED', 'NEEDS_REVIEW', 'NEEDS_REVIEW', 'UNKNOWN', 'NEEDS_REVIEW',
    ]);
    expect(health.reviewDueDocs.map(({ id }) => id)).toEqual(['changed', 'legacy-due', 'old-frozen']);
    expect(resolveKnowledgeReviewStatus({ status: 'VERIFIED', expiresAt: 'invalid' }, null, NOW)).toBe('UNKNOWN');
    // The old reminder does not invalidate a fresh authoritative projection.
    expect(resolveKnowledgeReviewStatus(reviews.get('valid-unlocked'), '2026-02-01T00:00:00Z', NOW)).toBe('VERIFIED');
    for (const [wire, label] of [
      ['VERIFIED', '已核验'], ['UNVERIFIED', '未核验'], ['NEEDS_REVIEW', '待复审'], ['UNKNOWN', '核验状态未确认'],
    ] as const) {
      expect(renderToStaticMarkup(<KnowledgeReviewBadge status={wire} />)).toContain(label);
    }
  });

  it('exposes finding knowledge first and omits creation pathways for a viewer', () => {
    const doc = makeDoc('读者可见规范', { isLocked: true });
    vi.spyOn(kbStore, 'getActiveWorkspace').mockReturnValue({
      id: 'workspace',
      name: '读者空间',
      slug: 'reader',
      icon: null,
      role: UserRole.VIEWER,
      ownerId: 'owner',
      createdAt: doc.createdAt,
    });
    vi.spyOn(kbStore, 'getAllDocs').mockReturnValue([doc]);
    vi.spyOn(kbStore, 'getTree').mockReturnValue([doc]);
    vi.spyOn(apiClient, 'getToken').mockReturnValue('');
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <WorkspaceDashboard onSelectDoc={() => {}} onOpenSearch={() => {}} onOpenTemplates={() => {}}
          onCreateRootDoc={() => {}} onCreateFromTemplate={() => {}} />
      </TooltipProvider>,
    );
    expect(html).toContain('全局检索知识库');
    expect(html).toContain('你在此空间拥有阅读权限');
    expect(html).toContain('核验状态未确认');
    expect(html).toContain('核验针对当前内容，定稿只限制编辑；两个状态独立。');
    expect(html).not.toMatch(/按模板创建页面|新建空白知识页|新建目录页|一键应用/);
  });

  it('batches authenticated lookup ids and leaves omitted results unknown', async () => {
    const docs = Array.from({ length: 103 }, (_, index) => `doc-${index}`);
    const spy = vi.spyOn(apiClient, 'queryKnowledgeReviews').mockImplementation(async (ids) => ({
      items: ids.filter((id) => id !== 'doc-8').map((docId) => ({ docId, knowledgeReview: { status: 'UNVERIFIED' } })),
    }));
    const result = await readKnowledgeReviewIndex([...docs, 'doc-19']);
    expect(spy.mock.calls.map(([ids]) => ids.length)).toEqual([100, 3]);
    expect(result.size).toBe(102);
    expect(resolveKnowledgeReviewStatus(result.get('doc-8'))).toBe('UNKNOWN');

    spy.mockRejectedValueOnce(new Error('disconnected'));
    await expect(readKnowledgeReviewIndex(docs)).rejects.toThrow('disconnected');
  });

  it('uses the existing authenticated API transport for reading and changing review state', async () => {
    const payload = { knowledgeReview: { status: 'UNVERIFIED' }, canRecordReview: false, canAssignMaintainer: true };
    const fetchStub = vi.fn().mockImplementation(() => Promise.resolve(new Response(
      JSON.stringify({ code: 0, message: 'ok', data: payload }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )));
    vi.stubGlobal('fetch', fetchStub);
    const client = new ApiClient();
    client.setToken('fixture-token');

    await expect(client.getKnowledgeReview('doc-one')).resolves.toEqual(payload);
    await client.assignKnowledgeMaintainer('doc-one', 'member-one');
    await client.recordKnowledgeReview('doc-one', { decision: 'STILL_VALID', snapshotId: 'snap-one', note: '已核对' });
    await client.queryKnowledgeReviews(['doc-one']);

    const requests = fetchStub.mock.calls.map(([url, options]) => [
      new URL(url, 'http://localhost').pathname.replace(/^.*?(\/documents\/|\/knowledge-reviews\/)/, '$1'),
      options.method ?? 'GET',
      options.body ? JSON.parse(options.body) : null,
      options.headers.Authorization,
    ]);
    expect(requests).toEqual([
      ['/documents/doc-one/knowledge-review', 'GET', null, 'Bearer fixture-token'],
      ['/documents/doc-one/knowledge-review/maintainer', 'PUT', { maintainerId: 'member-one' }, 'Bearer fixture-token'],
      ['/documents/doc-one/knowledge-review', 'POST', { decision: 'STILL_VALID', snapshotId: 'snap-one', note: '已核对' }, 'Bearer fixture-token'],
      ['/knowledge-reviews/query', 'POST', { docIds: ['doc-one'] }, 'Bearer fixture-token'],
    ]);
  });
});

describe('reader search filters', () => {
  it('sends the author and inclusive local calendar dates even for cross-workspace searches', async () => {
    const search = vi.spyOn(apiClient, 'searchAllWorkspaces').mockResolvedValue([]);
    const start = new Date(2026, 11, 1, 0, 0, 0, 0).toISOString();
    const end = new Date(2026, 11, 6, 23, 59, 59, 999).toISOString();
    await executeMultiFilterSearch({
      scope: 'all',
      query: ' 规范 ',
      onlyLocked: false,
      selectedTagId: 'not-sent-for-all',
      updatedRange: 'custom',
      authorId: 'member-one',
      startDate: '2026-12-01',
      endDate: '2026-12-06',
    });
    expect(search).toHaveBeenCalledWith({
      q: '规范', createdBy: 'member-one', updatedAfter: start, updatedBefore: end, limit: 30,
    });
    const criteria = { updatedAfter: start, updatedBefore: end, createdBy: 'member-one' };
    expect(matchesLocalSearchFilters(makeDoc('end-day', { updatedAt: end, createdBy: 'member-one' }), criteria)).toBe(true);
    expect(matchesLocalSearchFilters(makeDoc('wrong-author', { updatedAt: start, createdBy: 'member-two' }), criteria)).toBe(false);
    expect(matchesLocalSearchFilters(makeDoc('outside', {
      updatedAt: new Date(Date.parse(end) + 1).toISOString(), createdBy: 'member-one',
    }), criteria)).toBe(false);
  });

  it('rejects reverse or invalid windows before requesting, and accepts a single endpoint', async () => {
    const search = vi.spyOn(apiClient, 'search').mockResolvedValue([]);
    const params = { scope: 'workspace' as const, workspaceId: 'ws', query: '', onlyLocked: false,
      selectedTagId: '', updatedRange: 'custom' as const };
    await expect(executeMultiFilterSearch({ ...params, startDate: '2026-12-06', endDate: '2026-12-01' }))
      .rejects.toThrow('起始日期不得晚于结束日期');
    expect(search).not.toHaveBeenCalled();
    expect(resolveSearchDateWindow('custom', '2026-02-30')).toEqual(expect.objectContaining({ error: expect.any(String) }));
    await executeMultiFilterSearch({ ...params, endDate: '2026-12-06' });
    expect(search).toHaveBeenCalledWith('ws', {
      updatedBefore: new Date(2026, 11, 6, 23, 59, 59, 999).toISOString(), limit: 30,
    });
  });
});
