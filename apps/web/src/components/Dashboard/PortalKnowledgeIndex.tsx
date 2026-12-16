import { useId, useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import type { UserRole } from '@syncnote/shared';
import {
  CircleAlert,
  FolderTree,
  Lock,
  MessageSquareText,
  Shield,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import type { ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';
import { kbStore } from '../../services/knowledgeBaseStore';
import { buildWorkspacePath } from '../../services/workspaceNavigation';
import { cn } from '../../lib/utils';
import { DocEmblemIcon } from '../Editor/emblems';
import { KnowledgeReviewBadge } from '../KnowledgeReview/KnowledgeReviewBadge';
import { describeReviewReason } from '../KnowledgeReview/knowledgeReviewStatus';
import { useKnowledgeReviewIndex } from '../KnowledgeReview/useKnowledgeReviewIndex';
import { Button } from '../ui';
import { PortalDiscussionQueue } from './PortalDiscussionQueue';
import type { KnowledgeHealthSummary } from './dashboardInsights';
import {
  filterPortalIndex,
  formatIndexDate,
  PORTAL_PAGE_SIZE,
  PORTAL_STATUS_FILTERS,
  PORTAL_VIEWS,
  type PortalStatus,
  type PortalView,
} from './portalIndex';

export function PortalDocumentLink({
  doc,
  onSelectDoc,
  children,
  className,
}: {
  doc: ExtendedDocNode;
  onSelectDoc: (id: string) => void;
  children: React.ReactNode;
  className?: string;
}) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onSelectDoc(doc.id);
  };
  return (
    <a href={buildWorkspacePath(doc.workspaceId, doc.id)} onClick={onClick} className={className}>
      {children}
    </a>
  );
}

interface PortalKnowledgeIndexProps {
  docs: ExtendedDocNode[];
  workspaceId?: string;
  workspaceRole?: UserRole;
  userId?: string;
  memberNames: ReadonlyMap<string, string>;
  tags: TagItem[];
  favorites: string[];
  health: KnowledgeHealthSummary;
  reviewIndex: ReturnType<typeof useKnowledgeReviewIndex>;
  online: boolean;
  onSelectDoc: (id: string) => void;
  onOpenDocDiscussion?: (docId: string) => void;
  onToggleFavorite: (id: string) => Promise<void>;
  onOpenSearch?: () => void;
  onCreate?: () => void;
}

export function PortalKnowledgeIndex({
  docs,
  workspaceId,
  workspaceRole,
  userId,
  memberNames,
  tags,
  favorites,
  health,
  reviewIndex,
  online,
  onSelectDoc,
  onOpenDocDiscussion,
  onToggleFavorite,
  onOpenSearch,
  onCreate,
}: PortalKnowledgeIndexProps) {
  const [view, setView] = useState<PortalView>('all');
  const [status, setStatus] = useState<PortalStatus>('');
  const [tagId, setTagId] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [discussionsOpen, setDiscussionsOpen] = useState(false);
  const [limit, setLimit] = useState(PORTAL_PAGE_SIZE);
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const headingId = useId();
  const filtersId = useId();
  const discussionsId = useId();
  const statusInputId = useId();
  const tagInputId = useId();

  const activeTagId = tags.some((tag) => tag.id === tagId) ? tagId : '';
  const visible = useMemo(
    () => filterPortalIndex({ docs, health, view, status, tagId: activeTagId, favorites }),
    [docs, health, view, status, activeTagId, favorites],
  );
  const favoritesSet = useMemo(() => new Set(favorites), [favorites]);
  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const doc of docs) for (const id of doc.tags ?? []) counts.set(id, (counts.get(id) || 0) + 1);
    return counts;
  }, [docs]);
  const taggedOptions = tags.filter(({ id }) => tagCounts.has(id));
  const tagsById = useMemo(() => new Map(tags.map((tag) => [tag.id, tag])), [tags]);
  const discussionScope = discussionsOpen ? JSON.stringify(docs.map((doc) => doc.id).sort()) : '';
  const incomplete = docs.length > 0 && reviewIndex.reviews.size < docs.length;
  const reviewView = view === 'verified' || view === 'needsReview' || status === 'unverified';
  const filtered = Boolean(status || activeTagId);
  const knownEmpty = !reviewIndex.loading && (online ? !incomplete : !reviewView);

  const switchView = (next: PortalView) => {
    setView(next);
    setStatus('');
    setLimit(PORTAL_PAGE_SIZE);
  };
  const resetFilters = () => {
    setTagId('');
    setStatus('');
    setLimit(PORTAL_PAGE_SIZE);
  };
  const toggleFavorite = async (id: string) => {
    if (pending.has(id)) return;
    setPending((prev) => new Set(prev).add(id));
    try {
      await onToggleFavorite(id);
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  return (
    <section aria-label="知识目录" className="nt-portal-index min-w-0">
      <div className="nt-portal-index-header">
        <div className="flex min-w-0 items-center gap-2">
          <FolderTree size={16} className="shrink-0 text-accent" aria-hidden="true" />
          <h2 id={headingId} className="text-[15px] font-semibold text-ink">
            知识目录
          </h2>
        </div>
        <div className="nt-portal-index-tools">
          <span
            className="nt-portal-index-count whitespace-nowrap text-xs tabular-nums text-ink-muted"
            aria-live="polite"
          >
            {reviewView && !knownEmpty ? `${visible.length} 篇已确认` : `${visible.length} 篇可见`}
          </span>
          {onOpenDocDiscussion && docs.length > 0 && (
            <Button
              type="button"
              variant={discussionsOpen ? 'subtle' : 'ghost'}
              size="sm"
              className="nt-portal-discussion-trigger px-2 text-[12px]"
              aria-expanded={discussionsOpen}
              aria-controls={discussionsId}
              onClick={() => setDiscussionsOpen((open) => !open)}
            >
              <MessageSquareText size={13} aria-hidden="true" /> 待解决讨论
            </Button>
          )}
          {docs.length > 0 && (
            <Button
              variant={filtered ? 'subtle' : 'ghost'}
              size="sm"
              aria-expanded={filtersOpen}
              aria-controls={filtersId}
              className="px-2 text-[12px]"
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              筛选目录
              {filtered && (
                <span className="text-accent">
                  {' '}
                  · {Number(Boolean(status)) + Number(Boolean(activeTagId))}
                </span>
              )}
            </Button>
          )}
        </div>
      </div>

      <div className="nt-portal-index-tabs" role="group" aria-label="知识目录视图">
        {PORTAL_VIEWS.map(({ value, label }) => (
          <button
            type="button"
            key={value}
            className="nt-portal-index-tab"
            onClick={() => switchView(value)}
            aria-pressed={view === value}
          >
            {label}
          </button>
        ))}
      </div>

      {onOpenDocDiscussion && (
        <div id={discussionsId} hidden={!discussionsOpen}>
          {discussionsOpen && (
            <PortalDiscussionQueue
              key={discussionScope}
              panelId={`${discussionsId}-panel`}
              docs={docs}
              online={online}
              workspaceId={workspaceId}
              role={workspaceRole}
              userId={userId}
              onOpenDocDiscussion={onOpenDocDiscussion}
            />
          )}
        </div>
      )}

      {docs.length > 0 && (
        <div id={filtersId} hidden={!filtersOpen} className="nt-portal-filters">
          <div className="nt-portal-filter-field">
            <label htmlFor={statusInputId}>状态</label>
            <select
              id={statusInputId}
              aria-label="筛选知识状态"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as PortalStatus);
                setLimit(PORTAL_PAGE_SIZE);
              }}
            >
              <option value="">不限</option>
              {PORTAL_STATUS_FILTERS.filter(
                ({ value }) =>
                  !((view === 'verified' || view === 'needsReview') && value === 'unverified') &&
                  !(view === 'needsReview' && value === 'stale'),
              ).map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {taggedOptions.length > 0 && (
            <div className="nt-portal-filter-field">
              <label htmlFor={tagInputId}>标签</label>
              <select
                id={tagInputId}
                aria-label="筛选目录标签"
                value={activeTagId}
                onChange={(event) => {
                  setTagId(event.target.value);
                  setLimit(PORTAL_PAGE_SIZE);
                }}
              >
                <option value="">全部</option>
                {taggedOptions.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}（{tagCounts.get(tag.id)}）
                  </option>
                ))}
              </select>
            </div>
          )}
          {filtered && (
            <Button variant="ghost" size="sm" onClick={resetFilters} className="text-accent">
              清除筛选
            </Button>
          )}
        </div>
      )}

      {(reviewIndex.error || (reviewView && reviewIndex.loading)) && (
        <div className="nt-portal-review-notice" role={reviewIndex.error ? 'alert' : 'status'}>
          <CircleAlert size={14} className="shrink-0" aria-hidden="true" />
          <span>
            {reviewIndex.error ? `未能读取核验状态：${reviewIndex.error}` : '正在读取当前版本的核验状态…'}
          </span>
          {reviewIndex.error && (
            <Button variant="ghost" size="sm" onClick={reviewIndex.refresh}>
              重试核验
            </Button>
          )}
        </div>
      )}

      {visible.length > 0 ? (
        <ul className="nt-portal-index-list" aria-labelledby={headingId}>
          {visible.slice(0, limit).map((doc) => {
            const title = doc.title?.trim() || '未命名知识页';
            const ancestors = kbStore.getBreadcrumbTrail(doc.id).slice(0, -1);
            const path =
              ancestors
                .map((item) => item.title)
                .filter(Boolean)
                .join(' / ') || '空间根目录';
            const currentStatus = health.reviewStatusByDocId.get(doc.id) ?? 'UNKNOWN';
            const review = reviewIndex.reviews.get(doc.id);
            const rowTags = [...new Set(doc.tags ?? [])].flatMap((id) => {
              const tag = tagsById.get(id);
              return tag ? [tag] : [];
            });
            const maintainer = review?.maintainerId ? memberNames.get(review.maintainerId) : undefined;
            const dueAt = currentStatus === 'NEEDS_REVIEW' ? doc.reviewAt || review?.expiresAt : null;
            const reason = currentStatus === 'NEEDS_REVIEW' ? describeReviewReason(review?.reason) : null;
            const dateText = formatIndexDate(doc.updatedAt);
            const favorite = favoritesSet.has(doc.id);
            return (
              <li key={doc.id} className="nt-portal-index-row" data-child={doc.parentId ? 'true' : undefined}>
                <PortalDocumentLink
                  doc={doc}
                  onSelectDoc={onSelectDoc}
                  className="nt-portal-index-link group"
                >
                  <span
                    className={cn(
                      'nt-portal-page-icon',
                      doc.parentId ? 'nt-portal-page-icon--child' : 'nt-portal-page-icon--root',
                    )}
                    aria-hidden="true"
                  >
                    <DocEmblemIcon icon={doc.icon} size={17} />
                  </span>
                  <span className="nt-portal-index-document min-w-0">
                    <span className="nt-portal-index-title">{title}</span>
                    <span className="nt-portal-index-meta" title={path}>
                      {rowTags.length
                        ? rowTags.slice(0, 2).map((tag) => (
                            <span key={tag.id} className="nt-portal-index-tag" title={tag.name}>
                              <span
                                className="nt-portal-index-tag-dot"
                                style={{ backgroundColor: tag.color }}
                                aria-hidden="true"
                              />
                              <span>{tag.name}</span>
                            </span>
                          ))
                        : !maintainer && <span className="nt-portal-index-path">{path}</span>}
                      {maintainer && (
                        <span className="nt-portal-index-maintainer" title={`维护人：${maintainer}`}>
                          维护：{maintainer}
                        </span>
                      )}
                      {dateText && (
                        <time
                          className="nt-portal-index-date-compact"
                          dateTime={doc.updatedAt}
                          title={`更新于 ${formatIndexDate(doc.updatedAt, true)}`}
                        >
                          {dateText}
                        </time>
                      )}
                    </span>
                  </span>
                  <span className="nt-portal-index-row-status">
                    <KnowledgeReviewBadge status={currentStatus} />
                    {doc.isLocked && (
                      <span className="nt-portal-row-marker" title="已定稿只读；这与核验是不同状态">
                        <Lock size={11} aria-hidden="true" /> 已定稿
                      </span>
                    )}
                    {doc.isRestricted && (
                      <span className="nt-portal-row-marker">
                        <Shield size={11} aria-hidden="true" /> 受限
                      </span>
                    )}
                    {reason && view === 'needsReview' && (
                      <span className="text-xs text-ink-muted">{reason}</span>
                    )}
                    {dueAt && !reason && (
                      <time className="text-xs text-ink-muted" dateTime={dueAt}>
                        复审 {formatIndexDate(dueAt, true)}
                      </time>
                    )}
                  </span>
                  {dateText && (
                    <time
                      className="nt-portal-index-date"
                      dateTime={doc.updatedAt}
                      title={`更新于 ${formatIndexDate(doc.updatedAt, true)}`}
                    >
                      {dateText}
                    </time>
                  )}
                </PortalDocumentLink>
                <div className="nt-portal-index-row-actions">
                  {onOpenDocDiscussion && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="nt-portal-row-discuss"
                      aria-label={`讨论：${title}`}
                      title={`打开讨论：${title}`}
                      onClick={() => onOpenDocDiscussion(doc.id)}
                    >
                      <MessageSquareText size={13} aria-hidden="true" /> <span>讨论</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="nt-portal-index-star"
                    aria-label={favorite ? `取消收藏 ${title}` : `收藏 ${title}`}
                    aria-pressed={favorite}
                    disabled={pending.has(doc.id)}
                    onClick={() => void toggleFavorite(doc.id)}
                  >
                    <Star size={14} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="nt-portal-index-empty">
          <strong>
            {reviewView && !knownEmpty
              ? reviewIndex.loading
                ? '正在核对目录'
                : '暂无可确认的结果'
              : filtered
                ? '没有符合筛选条件的页面'
                : view === 'favorites'
                  ? '还没有收藏'
                  : view === 'verified'
                    ? '暂无已核验知识'
                    : view === 'needsReview'
                      ? '当前没有待复审页面'
                      : '当前目录暂无可见页面'}
          </strong>
          <p>
            {reviewView && !knownEmpty
              ? '核验结果未完整读取。可以返回全部目录查阅，不会把定稿误标为已核验。'
              : filtered
                ? '换一个标签或清除筛选后重试。'
                : view === 'favorites'
                  ? '在目录条目末尾点亮星标，之后可在这里直达。'
                  : view === 'verified' || view === 'needsReview'
                    ? '定稿限制编辑，不代表当前版本已经核验。'
                    : onCreate
                      ? '可搜索其他有权访问的空间，或从团队模板开始沉淀。'
                      : '可搜索其他有权访问的空间。'}
          </p>
          <div className="flex flex-wrap gap-2">
            {filtered && (
              <Button variant="outline" onClick={resetFilters}>
                清除筛选
              </Button>
            )}
            {view !== 'all' && (
              <Button variant="outline" onClick={() => switchView('all')}>
                返回全部目录
              </Button>
            )}
            {view === 'all' && !filtered && onOpenSearch && (
              <Button variant="outline" onClick={onOpenSearch}>
                跨空间搜索
              </Button>
            )}
            {view === 'all' && !filtered && onCreate && (
              <Button variant="accent" onClick={onCreate}>
                创建知识页
              </Button>
            )}
          </div>
        </div>
      )}

      {visible.length > limit && (
        <div className="nt-portal-index-more">
          <span>
            已显示 {limit} / {visible.length} 篇
          </span>
          <Button variant="outline" onClick={() => setLimit((count) => count + PORTAL_PAGE_SIZE)}>
            显示更多
          </Button>
        </div>
      )}
      {visible.length > 0 && reviewView && incomplete && !reviewIndex.loading && !reviewIndex.error && (
        <p className="py-2 text-xs text-ink-muted">部分页面核验状态未确认，当前只显示已取得依据的条目。</p>
      )}
    </section>
  );
}
