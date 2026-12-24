import { Activity, ArrowRight, ArrowUpRight, Clock3, History, Lock, Shield, Star } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ExtendedDocNode } from '../../services/knowledgeBaseStore';
import type { KnowledgeReviewProjection } from '../../services/knowledgeReview';
import { projectDocumentVisits, type DocumentVisit } from '../../services/recentDocumentVisits';
import { DocEmblemIcon } from '../Editor/emblems';
import { describeReviewReason } from '../KnowledgeReview/knowledgeReviewStatus';
import { PortalDocumentLink } from './PortalKnowledgeIndex';
import { formatIndexDate } from './portalIndex';

const PREVIEW_SIZE = 3;

export type WorkboardSectionKey = 'due' | 'recent' | 'saved' | 'updated';

export function collectWorkboardItems(
  workspaceId: string,
  docs: readonly ExtendedDocNode[],
  visits: readonly DocumentVisit[],
  favorites: readonly string[],
  reviewDue: readonly ExtendedDocNode[],
  updatedLimit = PREVIEW_SIZE,
) {
  const visible = docs.filter((doc) => doc.workspaceId === workspaceId);
  const byId = new Map(visible.map((doc) => [doc.id, doc]));
  const onThisBoard = (ids: readonly string[]) =>
    [...new Set(ids)]
      .flatMap((id) => {
        const doc = byId.get(id);
        return doc ? [doc] : [];
      })
      .slice(0, PREVIEW_SIZE);
  const due = onThisBoard(reviewDue.map(({ id }) => id));
  const recent = projectDocumentVisits(visits, visible, workspaceId).slice(0, PREVIEW_SIZE);
  const saved = onThisBoard(favorites);
  const updated = visible
    .map((doc) => ({ doc, time: Date.parse(doc.updatedAt) }))
    .filter((item) => Number.isFinite(item.time))
    .sort((a, b) => b.time - a.time || a.doc.id.localeCompare(b.doc.id))
    .slice(0, Math.max(0, updatedLimit))
    .map(({ doc }) => doc);
  return { due, recent, saved, updated };
}

function resolveParentLabel(doc: ExtendedDocNode, byId: ReadonlyMap<string, ExtendedDocNode>): string {
  if (!doc.parentId) return '空间根目录';
  const parent = byId.get(doc.parentId);
  if (!parent || parent.workspaceId !== doc.workspaceId) return '空间根目录';
  return parent.title?.trim() || '未命名知识页';
}

function WorkboardSection({
  name,
  icon,
  className,
  subtitle,
  children,
}: {
  name: string;
  icon: ReactNode;
  className?: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={name} className={className || 'nt-workboard-section'}>
      <h2>
        <span className="nt-workboard-heading-main">
          {icon}
          <span>{name}</span>
        </span>
        {subtitle && <span className="nt-workboard-heading-sub">{subtitle}</span>}
      </h2>
      <ul>{children}</ul>
    </section>
  );
}

function DocRow({
  doc,
  detail,
  onSelectDoc,
}: {
  doc: ExtendedDocNode;
  detail?: ReactNode;
  onSelectDoc: (id: string) => void;
}) {
  const title = doc.title?.trim() || '未命名知识页';
  return (
    <li>
      <PortalDocumentLink className="nt-workboard-link nt-focus" doc={doc} onSelectDoc={onSelectDoc}>
        <DocEmblemIcon icon={doc.icon} size={14} className="nt-workboard-icon shrink-0" />
        <div className="min-w-0">
          <span className="nt-workboard-title" title={title}>
            {title}
          </span>
          {detail && <div className="nt-workboard-detail">{detail}</div>}
        </div>
        <ArrowRight className="nt-workboard-arrow shrink-0" size={13} aria-hidden="true" />
      </PortalDocumentLink>
    </li>
  );
}

function WorkboardTime({ date, label }: { date: string; label: string }) {
  const formatted = formatIndexDate(date);
  if (!formatted) return null;
  return (
    <time dateTime={date} title={`${label} ${formatIndexDate(date, true)}`}>
      {label} {formatted}
    </time>
  );
}

export function PortalWorkboard({
  workspaceId,
  docs,
  visits,
  favorites,
  reviewDue,
  reviews,
  onSelectDoc,
  layout = 'grid',
  sections,
  updatedLimit = PREVIEW_SIZE,
}: {
  workspaceId: string;
  docs: readonly ExtendedDocNode[];
  visits: readonly DocumentVisit[];
  favorites: readonly string[];
  reviewDue: readonly ExtendedDocNode[];
  reviews: ReadonlyMap<string, KnowledgeReviewProjection>;
  onSelectDoc: (id: string) => void;
  layout?: 'grid' | 'shelf' | 'rail';
  sections?: readonly WorkboardSectionKey[];
  updatedLimit?: number;
}) {
  const { due, recent, saved, updated } = collectWorkboardItems(
    workspaceId,
    docs,
    visits,
    favorites,
    reviewDue,
    updatedLimit,
  );
  const byId = new Map(docs.filter((doc) => doc.workspaceId === workspaceId).map((doc) => [doc.id, doc]));
  const enabled = new Set<WorkboardSectionKey>(sections ?? ['due', 'recent', 'saved', 'updated']);
  const showDue = enabled.has('due') && due.length > 0;
  const showRecent = enabled.has('recent') && recent.length > 0;
  const showSaved = enabled.has('saved') && saved.length > 0;
  const showUpdated = enabled.has('updated') && updated.length > 0;

  if (!showDue && !showRecent && !showSaved && !showUpdated) return null;

  if (layout === 'shelf') {
    if (!showRecent) return null;
    return (
      <section aria-label="最近访问" className="nt-resume-shelf">
        <div className="nt-resume-head">
          <h2>
            <History size={14} className="shrink-0 text-accent" aria-hidden="true" />
            <span>最近访问</span>
          </h2>
          <span className="nt-resume-sub">继续上次阅读</span>
        </div>
        <ul className="nt-resume-grid">
          {recent.map(({ doc, visitedAt }) => {
            const title = doc.title?.trim() || '未命名知识页';
            const parentLabel = resolveParentLabel(doc, byId);
            return (
              <li key={doc.id} className="min-w-0">
                <PortalDocumentLink doc={doc} onSelectDoc={onSelectDoc} className="nt-resume-card nt-focus">
                  <div className="nt-resume-card-top">
                    <span className="nt-resume-icon" aria-hidden="true">
                      <DocEmblemIcon icon={doc.icon} size={16} />
                    </span>
                    <div className="nt-resume-card-meta">
                      <WorkboardTime date={new Date(visitedAt).toISOString()} label="本机访问" />
                      <ArrowUpRight size={13} className="nt-resume-arrow shrink-0" aria-hidden="true" />
                    </div>
                  </div>
                  <span className="nt-resume-title" title={title}>
                    {title}
                  </span>
                  <div className="nt-resume-card-foot">
                    <span className="nt-resume-path" title={parentLabel}>
                      {parentLabel}
                    </span>
                    <span className="nt-resume-flags">
                      {doc.isLocked && (
                        <span className="nt-resume-flag" title="已定稿：正文锁定">
                          <Lock size={10} aria-hidden="true" /> 定稿
                        </span>
                      )}
                      {doc.isRestricted && (
                        <span className="nt-resume-flag" title="受限页面">
                          <Shield size={10} aria-hidden="true" /> 受限
                        </span>
                      )}
                    </span>
                  </div>
                </PortalDocumentLink>
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

  if (layout === 'rail') {
    return (
      <div className="nt-rail-workboard">
        {showDue && (
          <WorkboardSection
            name="待复审"
            className="nt-rail-section nt-rail-section--due"
            subtitle={`${due.length} 篇`}
            icon={<Activity size={14} className="shrink-0 text-status-wip" aria-hidden="true" />}
          >
            {due.map((doc) => {
              const title = doc.title?.trim() || '未命名知识页';
              const review = reviews.get(doc.id);
              const reason = describeReviewReason(review?.reason);
              const dueDate = review?.expiresAt || doc.reviewAt;
              return (
                <li key={doc.id}>
                  <PortalDocumentLink doc={doc} onSelectDoc={onSelectDoc} className="nt-rail-due-link nt-focus">
                    <DocEmblemIcon icon={doc.icon} size={14} className="mt-0.5 shrink-0 text-status-wip" />
                    <div className="min-w-0 flex-1">
                      <span className="nt-rail-item-title" title={title}>
                        {title}
                      </span>
                      <div className="nt-rail-item-detail">
                        {reason || (dueDate ? <WorkboardTime date={dueDate} label="复审到期" /> : '需要重新核验')}
                      </div>
                    </div>
                  </PortalDocumentLink>
                </li>
              );
            })}
          </WorkboardSection>
        )}

        {showUpdated && (
          <WorkboardSection
            name="最近更新"
            className="nt-rail-section nt-rail-section--timeline"
            icon={<Clock3 size={14} className="shrink-0 text-ink-muted" aria-hidden="true" />}
          >
            {updated.map((doc) => {
              const title = doc.title?.trim() || '未命名知识页';
              const parentLabel = resolveParentLabel(doc, byId);
              return (
                <li key={doc.id} className="nt-rail-timeline-item">
                  <span className="nt-rail-timeline-dot" aria-hidden="true" />
                  <PortalDocumentLink doc={doc} onSelectDoc={onSelectDoc} className="nt-rail-timeline-link nt-focus">
                    <span className="nt-rail-item-title" title={title}>
                      {title}
                    </span>
                    <div className="nt-rail-timeline-meta">
                      <span className="truncate" title={parentLabel}>
                        {parentLabel}
                      </span>
                      <span className="nt-rail-timeline-sep" aria-hidden="true">
                        ·
                      </span>
                      <WorkboardTime date={doc.updatedAt} label="文档更新" />
                    </div>
                  </PortalDocumentLink>
                </li>
              );
            })}
          </WorkboardSection>
        )}

        {showSaved && (
          <WorkboardSection
            name="常用收藏"
            className="nt-rail-section nt-rail-section--saved"
            icon={<Star size={14} className="shrink-0 text-accent" aria-hidden="true" />}
          >
            {saved.map((doc) => {
              const title = doc.title?.trim() || '未命名知识页';
              const parentLabel = resolveParentLabel(doc, byId);
              return (
                <li key={doc.id}>
                  <PortalDocumentLink doc={doc} onSelectDoc={onSelectDoc} className="nt-rail-saved-link nt-focus">
                    <DocEmblemIcon icon={doc.icon} size={14} className="nt-workboard-icon shrink-0" />
                    <div className="min-w-0 flex-1">
                      <span className="nt-rail-item-title" title={title}>
                        {title}
                      </span>
                      <div className="nt-rail-item-detail truncate" title={parentLabel}>
                        {parentLabel}
                      </div>
                    </div>
                    <ArrowRight className="nt-workboard-arrow shrink-0" size={12} aria-hidden="true" />
                  </PortalDocumentLink>
                </li>
              );
            })}
          </WorkboardSection>
        )}
      </div>
    );
  }

  return (
    <div aria-label="空间摘要" className="nt-workboard">
      {showDue && (
        <WorkboardSection name="待复审" icon={<Activity size={15} className="text-status-wip" aria-hidden="true" />}>
          {due.map((doc) => {
            const review = reviews.get(doc.id);
            const reason = describeReviewReason(review?.reason);
            const dueDate = review?.expiresAt || doc.reviewAt;
            return (
              <DocRow
                key={doc.id}
                doc={doc}
                onSelectDoc={onSelectDoc}
                detail={reason || (dueDate ? <WorkboardTime date={dueDate} label="复审到期" /> : undefined)}
              />
            );
          })}
        </WorkboardSection>
      )}
      {showRecent && (
        <WorkboardSection name="最近访问" icon={<History size={15} aria-hidden="true" />}>
          {recent.map(({ doc, visitedAt }) => (
            <DocRow
              key={doc.id}
              doc={doc}
              onSelectDoc={onSelectDoc}
              detail={<WorkboardTime date={new Date(visitedAt).toISOString()} label="本机访问" />}
            />
          ))}
        </WorkboardSection>
      )}
      {showSaved && (
        <WorkboardSection name="常用收藏" icon={<Star size={15} aria-hidden="true" />}>
          {saved.map((doc) => (
            <DocRow key={doc.id} doc={doc} onSelectDoc={onSelectDoc} />
          ))}
        </WorkboardSection>
      )}
      {showUpdated && (
        <WorkboardSection name="最近更新" icon={<Clock3 size={15} aria-hidden="true" />}>
          {updated.map((doc) => (
            <DocRow
              key={doc.id}
              doc={doc}
              onSelectDoc={onSelectDoc}
              detail={<WorkboardTime date={doc.updatedAt} label="文档更新" />}
            />
          ))}
        </WorkboardSection>
      )}
    </div>
  );
}
