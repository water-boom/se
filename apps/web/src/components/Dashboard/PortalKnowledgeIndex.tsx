import { useEffect, useId, useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import type { UserRole } from '@syncnote/shared';
import {
  CircleAlert,
  ChevronDown,
  FolderTree,
  Lock,
  MessageSquareText,
  Shield,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import type { ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';
import { buildWorkspacePath } from '../../services/workspaceNavigation';
import { cn } from '../../lib/utils';
import { DocEmblemIcon } from '../Editor/emblems';
import { KnowledgeReviewBadge } from '../KnowledgeReview/KnowledgeReviewBadge';
import { describeReviewReason } from '../KnowledgeReview/knowledgeReviewStatus';
import { useKnowledgeReviewIndex } from '../KnowledgeReview/useKnowledgeReviewIndex';
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui';
import { PortalDiscussionQueue } from './PortalDiscussionQueue';
import { teamRequirement, useTeamAvailability } from '../../hooks/useTeamAvailability';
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

const ALL_FILTER_VALUE = '__all__';
const PORTAL_STATE_STORAGE_PREFIX = 'noter:portal-index:v2:';

interface StoredPortalIndexState {
  userId?: string;
  indexOpen: boolean;
  filtersOpen: boolean;
  view: PortalView;
  status: PortalStatus;
  tagId: string;
}

const VALID_VIEWS = new Set<string>(PORTAL_VIEWS.map((item) => item.value));
const VALID_STATUSES = new Set<string>(['', ...PORTAL_STATUS_FILTERS.map((item) => item.value)]);

function readStoredPortalState(workspaceId?: string, userId?: string): StoredPortalIndexState {
  const fallback: StoredPortalIndexState = {
    indexOpen: true,
    filtersOpen: false,
    view: 'all',
    status: '',
    tagId: '',
  };
  if (!workspaceId || typeof window === 'undefined') return fallback;
  try {
    const raw = window.sessionStorage.getItem(`${PORTAL_STATE_STORAGE_PREFIX}${workspaceId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredPortalIndexState> | null;
    if (!parsed || typeof parsed !== 'object') return fallback;
    if (parsed.userId !== userId) return fallback;
    return {
      indexOpen: Boolean(parsed.indexOpen),
      filtersOpen: Boolean(parsed.filtersOpen),
      view: typeof parsed.view === 'string' && VALID_VIEWS.has(parsed.view) ? (parsed.view as PortalView) : 'all',
      status:
        typeof parsed.status === 'string' && VALID_STATUSES.has(parsed.status)
          ? (parsed.status as PortalStatus)
          : '',
      tagId: typeof parsed.tagId === 'string' ? parsed.tagId : '',
    };
  } catch {
    return fallback;
  }
}

function writeStoredPortalState(
  workspaceId: string | undefined,
  userId: string | undefined,
  state: Omit<StoredPortalIndexState, 'userId'>,
) {
  if (!workspaceId || typeof window === 'undefined') return;
  try {
    const payload: StoredPortalIndexState = { ...state, ...(userId ? { userId } : {}) };
    window.sessionStorage.setItem(`${PORTAL_STATE_STORAGE_PREFIX}${workspaceId}`, JSON.stringify(payload));
  } catch {
    // 隐私模式或存储受限时静默降级，不阻断门户交互
  }
}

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
  compact?: boolean;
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
  compact = false,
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
  const availability = useTeamAvailability(workspaceId);
  const discussionRequirement = teamRequirement(availability, '检查讨论动态') || '服务暂不可用，恢复连接后再汇总讨论。';
  const discussionUnavailable =
    availability === 'demo' ? '本地体验' :
      availability === 'signed-out' ? '需登录' :
        availability === 'offline' ? '网络已断开' : '暂不可用';
  const initialStored = useMemo(() => readStoredPortalState(workspaceId, userId), [workspaceId, userId]);
  const [view, setView] = useState<PortalView>(initialStored.view);
  const [status, setStatus] = useState<PortalStatus>(initialStored.status);
  const [tagId, setTagId] = useState(initialStored.tagId);
  const [filtersOpen, setFiltersOpen] = useState(initialStored.filtersOpen);
  const [indexOpen, setIndexOpen] = useState(initialStored.indexOpen);
  // Opening the home page never starts comment reads; this is a one-visit request.
  const [discussionsOpen, setDiscussionsOpen] = useState(false);
  const indexVisible = !compact || indexOpen || docs.length === 0;
  const [limit, setLimit] = useState(PORTAL_PAGE_SIZE);
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    writeStoredPortalState(workspaceId, userId, {
      indexOpen,
      filtersOpen,
      view,
      status,
      tagId,
    });
  }, [workspaceId, userId, indexOpen, filtersOpen, view, status, tagId]);
  const headingId = useId();
  const indexId = useId();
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
  const documentsById = useMemo(() => new Map(docs.map((doc) => [doc.id, doc])), [docs]);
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
  const knownEmpty = !reviewView || (online && !reviewIndex.loading && !reviewIndex.error && !incomplete);
  const localExperience = availability === 'demo';
  const searchAvailable = online || localExperience;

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
    <section aria-label="知识目录" className={cn('nt-portal-index min-w-0', compact && 'nt-portal-catalog-preview')}>
      <div className="nt-portal-index-header">
        <div className="flex min-w-0 items-center gap-2">
          <FolderTree size={16} className="shrink-0 text-accent" aria-hidden="true" />
          <h2 id={headingId} className="text-[15px] font-semibold text-ink">
            知识目录
          </h2>
          <span
            className="nt-portal-count-pill nt-portal-index-count whitespace-nowrap tabular-nums"
            aria-live="polite"
          >
            {!indexVisible
              ? `${docs.length} 篇可见`
              : reviewView && !knownEmpty
                ? `${visible.length} 篇已确认`
                : `${visible.length} 篇可见`}
          </span>
        </div>
        <div className="nt-portal-index-tools">
          {onOpenDocDiscussion && docs.length > 0 && (
            <Button
              type="button"
              variant={discussionsOpen ? 'subtle' : 'ghost'}
              size="sm"
              className="nt-portal-discussion-trigger noter-print-hide h-8 px-2.5 text-[12px]"
              disabled={!online}
              title={online ? undefined : discussionRequirement}
              aria-expanded={online && discussionsOpen}
              aria-controls={discussionsId}
              onClick={() => setDiscussionsOpen((open) => !open)}
            >
              <MessageSquareText size={13} aria-hidden="true" /> 讨论动态{!online && `（${discussionUnavailable}）`}
            </Button>
          )}
          {indexVisible && docs.length > 0 && (
            <Button
              variant={filtered ? 'subtle' : 'ghost'}
              size="sm"
              aria-expanded={filtersOpen}
              aria-controls={filtersId}
              className="noter-print-hide h-8 px-2.5 text-[12px]"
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
          {compact && docs.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={indexVisible}
              aria-controls={indexId}
              className="noter-print-hide h-8 px-2 text-[12px] text-ink-muted hover:text-ink"
              onClick={() => setIndexOpen((open) => !open)}
            >
              {indexVisible ? '收起知识目录' : '浏览知识目录'}
              <ChevronDown
                size={13}
                className={cn('transition-transform duration-150', indexVisible && 'rotate-180')}
                aria-hidden="true"
              />
            </Button>
          )}
        </div>
      </div>

      {onOpenDocDiscussion && (
        <div id={discussionsId} hidden={!online || !discussionsOpen}>
          {online && discussionsOpen && (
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

      {(reviewIndex.error || (indexVisible && reviewView && reviewIndex.loading)) && (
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

      <div id={indexId} className="nt-portal-index-details" hidden={!indexVisible}>
        <div className="nt-portal-index-tabs noter-print-hide" role="group" aria-label="知识目录视图">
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

        {docs.length > 0 && (
          <p className="nt-portal-index-note">
            核验针对当前内容，定稿只限制编辑；两个状态独立。
          </p>
        )}
        {docs.length > 0 && (
          <div id={filtersId} hidden={!filtersOpen} className="nt-portal-filters noter-print-hide">
            <div className="nt-portal-filter-field">
              <label htmlFor={statusInputId}>状态</label>
              <Select
                value={status || ALL_FILTER_VALUE}
                onValueChange={(next) => {
                  setStatus((next === ALL_FILTER_VALUE ? '' : next) as PortalStatus);
                  setLimit(PORTAL_PAGE_SIZE);
                }}
              >
                <SelectTrigger
                  id={statusInputId}
                  aria-label="筛选知识状态"
                  className="h-8 w-auto min-w-[104px] max-w-[160px] text-xs"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_FILTER_VALUE}>不限</SelectItem>
                  {PORTAL_STATUS_FILTERS.filter(
                    ({ value }) =>
                      !((view === 'verified' || view === 'needsReview') && value === 'unverified') &&
                      !(view === 'needsReview' && value === 'stale'),
                  ).map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {taggedOptions.length > 0 && (
              <div className="nt-portal-filter-field">
                <label htmlFor={tagInputId}>标签</label>
                <Select
                  value={activeTagId || ALL_FILTER_VALUE}
                  onValueChange={(next) => {
                    setTagId(next === ALL_FILTER_VALUE ? '' : next);
                    setLimit(PORTAL_PAGE_SIZE);
                  }}
                >
                  <SelectTrigger
                    id={tagInputId}
                    aria-label="筛选目录标签"
                    className="h-8 w-auto min-w-[104px] max-w-[180px] text-xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_FILTER_VALUE}>全部</SelectItem>
                    {taggedOptions.map((tag) => (
                      <SelectItem key={tag.id} value={tag.id}>
                        {tag.name}（{tagCounts.get(tag.id)}）
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {filtered && (
              <Button variant="ghost" size="sm" onClick={resetFilters} className="text-accent">
                清除筛选
              </Button>
            )}
          </div>
        )}

        {visible.length > 0 ? (
          <ul className="nt-portal-index-list" aria-labelledby={headingId}>
            {visible.slice(0, limit).map((doc) => {
              const title = doc.title?.trim() || '未命名知识页';
              const ancestorTitles: string[] = [];
              const seen = new Set([doc.id]);
              let parentId = doc.parentId;
              while (parentId && !seen.has(parentId)) {
                const parent = documentsById.get(parentId);
                if (!parent || parent.workspaceId !== doc.workspaceId) break;
                seen.add(parentId);
                if (parent.title) ancestorTitles.unshift(parent.title);
                parentId = parent.parentId;
              }
              const path = ancestorTitles.join(' / ') || '空间根目录';
              const directParentTitle = ancestorTitles.length > 0 ? ancestorTitles[ancestorTitles.length - 1] : '';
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
                        {rowTags.length > 0 ? (
                          <>
                            {rowTags.slice(0, 2).map((tag) => (
                              <span key={tag.id} className="nt-portal-index-tag" title={tag.name}>
                                <span
                                  className="nt-portal-index-tag-dot"
                                  style={{ backgroundColor: tag.color }}
                                  aria-hidden="true"
                                />
                                <span>{tag.name}</span>
                              </span>
                            ))}
                            {directParentTitle && (
                              <span
                                className="nt-portal-index-path nt-portal-index-path--after-tag"
                                title={path}
                              >
                                {directParentTitle}
                              </span>
                            )}
                          </>
                        ) : (
                          !maintainer && <span className="nt-portal-index-path">{path}</span>
                        )}
                        {maintainer && (
                          <span className="nt-portal-index-maintainer" title={`维护人：${maintainer}`}>
                            维护：{maintainer}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="nt-portal-index-row-status">
                      <KnowledgeReviewBadge status={currentStatus} />
                      {doc.isLocked && (
                        <span className="nt-portal-row-pill" title="已定稿：正文锁定">
                          <Lock size={11} aria-hidden="true" /> 已定稿
                        </span>
                      )}
                      {doc.isRestricted && (
                        <span className="nt-portal-row-pill nt-portal-row-pill--restricted">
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
                  <div className="nt-portal-index-row-actions noter-print-hide">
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
                  : '还不能确认当前版本的核验状态'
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
                ? teamRequirement(availability, '读取核验状态') || '可以返回全部目录继续阅读；定稿不等同于核验。'
                : filtered
                  ? '换一个标签或清除筛选后重试。'
                  : view === 'favorites'
                    ? '在目录条目末尾点亮星标，之后可在这里直达。'
                    : view === 'verified' || view === 'needsReview'
                      ? '返回全部目录，继续查看你有权访问的页面。'
                      : localExperience
                        ? '可在本地体验空间检索。登录团队账号才能查找其他空间。'
                        : online
                          ? '可搜索其他有权访问的空间。'
                          : '恢复连接后可以检索其他有权访问的空间。'}
            </p>
            <div className="flex flex-wrap gap-2">
              {filtered && (
                <Button variant="outline" onClick={resetFilters}>
                  清除筛选
                </Button>
              )}
              {view !== 'all' && (
                <Button variant="outline" onClick={() => { resetFilters(); switchView('all'); }}>
                  返回全部目录
                </Button>
              )}
              {view === 'all' && !filtered && searchAvailable && onOpenSearch && (
                <Button variant="outline" onClick={onOpenSearch}>
                  {online ? "跨空间搜索" : "在本空间检索"}
                </Button>
              )}
              {view === 'all' && !filtered && searchAvailable && onCreate && (
                <Button variant="accent" onClick={onCreate}>
                  创建知识页
                </Button>
              )}
            </div>
          </div>
        )}

        {visible.length > limit && (
          <div className="nt-portal-index-more noter-print-hide">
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
      </div>
    </section>
  );
}
