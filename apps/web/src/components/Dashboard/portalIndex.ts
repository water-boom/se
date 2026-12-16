import type { ExtendedDocNode } from '../../services/knowledgeBaseStore';
import type { KnowledgeHealthSummary } from './dashboardInsights';

export const PORTAL_PAGE_SIZE = 24;

export type PortalView = 'all' | 'verified' | 'needsReview' | 'recent' | 'favorites';
export type PortalStatus = '' | 'unverified' | 'locked' | 'stale' | 'untagged';

export const PORTAL_VIEWS: ReadonlyArray<{ value: PortalView; label: string }> = [
  { value: 'all', label: '全部目录' },
  { value: 'verified', label: '已核验知识' },
  { value: 'needsReview', label: '待复审' },
  { value: 'recent', label: '最近更新' },
  { value: 'favorites', label: '我的收藏' },
];

export const PORTAL_STATUS_FILTERS: ReadonlyArray<{ value: Exclude<PortalStatus, ''>; label: string }> = [
  { value: 'locked', label: '已定稿' },
  { value: 'unverified', label: '未核验' },
  { value: 'stale', label: '长期未更新' },
  { value: 'untagged', label: '未归类标签' },
];

const shortDate = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' });
const fullDate = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function formatIndexDate(value?: string | null, includeYear = false) {
  const time = value ? Date.parse(value) : NaN;
  if (!Number.isFinite(time)) return '';
  const label = (includeYear ? fullDate : shortDate).format(time);
  return includeYear ? label.replace(/\//g, '-') : label;
}

export function filterPortalIndex({
  docs,
  health,
  view,
  status,
  tagId,
  favorites,
}: {
  docs: ExtendedDocNode[];
  health: KnowledgeHealthSummary;
  view: PortalView;
  status: PortalStatus;
  tagId: string;
  favorites: string[];
}) {
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  const candidates =
    view === 'verified'
      ? health.verifiedDocs
      : view === 'needsReview'
        ? health.reviewDueDocs
        : view === 'recent'
          ? [...docs].sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
          : view === 'favorites'
            ? [...new Set(favorites)].flatMap((id) => {
                const doc = byId.get(id);
                return doc ? [doc] : [];
              })
            : docs;

  const stale = status === 'stale' ? new Set(health.staleDocs.map((doc) => doc.id)) : null;
  return candidates.filter((doc) => {
    if (tagId && !doc.tags?.includes(tagId)) return false;
    if (status === 'locked') return doc.isLocked;
    if (status === 'unverified') return health.reviewStatusByDocId.get(doc.id) === 'UNVERIFIED';
    if (status === 'stale') return stale?.has(doc.id) ?? false;
    if (status === 'untagged') return !doc.tags?.length;
    return true;
  });
}
