import { Activity, ArrowRight, Clock3, History, Star } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ExtendedDocNode } from '../../services/knowledgeBaseStore';
import type { KnowledgeReviewProjection } from '../../services/knowledgeReview';
import { projectDocumentVisits, type DocumentVisit } from '../../services/recentDocumentVisits';
import { DocEmblemIcon } from '../Editor/emblems';
import { describeReviewReason } from '../KnowledgeReview/knowledgeReviewStatus';
import { PortalDocumentLink } from './PortalKnowledgeIndex';
import { formatIndexDate } from './portalIndex';

const PREVIEW_SIZE = 3;

export function collectWorkboardItems(
  workspaceId: string,
  docs: readonly ExtendedDocNode[],
  visits: readonly DocumentVisit[],
  favorites: readonly string[],
  reviewDue: readonly ExtendedDocNode[],
) {
  const visible = docs.filter((doc) => doc.workspaceId === workspaceId);
  const byId = new Map(visible.map((doc) => [doc.id, doc]));
  const onThisBoard = (ids: readonly string[]) =>
    [...new Set(ids)].flatMap((id) => {
      const doc = byId.get(id);
      return doc ? [doc] : [];
    }).slice(0, PREVIEW_SIZE);
  const due = onThisBoard(reviewDue.map(({ id }) => id));
  const recent = projectDocumentVisits(visits, visible, workspaceId).slice(0, PREVIEW_SIZE);
  const saved = onThisBoard(favorites);
  const updated = visible
    .map((doc) => ({ doc, time: Date.parse(doc.updatedAt) }))
    .filter((item) => Number.isFinite(item.time))
    .sort((a, b) => b.time - a.time || a.doc.id.localeCompare(b.doc.id))
    .slice(0, PREVIEW_SIZE)
    .map(({ doc }) => doc);
  return { due, recent, saved, updated };
}

function WorkboardSection({ name, icon, children }: { name: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={name} className="nt-workboard-section">
      <h2>{icon}{name}</h2>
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
          <span className="nt-workboard-title" title={title}>{title}</span>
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
  return <time dateTime={date} title={`${label} ${formatIndexDate(date, true)}`}>{label} {formatted}</time>;
}

export function PortalWorkboard({
  workspaceId,
  docs,
  visits,
  favorites,
  reviewDue,
  reviews,
  onSelectDoc,
}: {
  workspaceId: string;
  docs: readonly ExtendedDocNode[];
  visits: readonly DocumentVisit[];
  favorites: readonly string[];
  reviewDue: readonly ExtendedDocNode[];
  reviews: ReadonlyMap<string, KnowledgeReviewProjection>;
  onSelectDoc: (id: string) => void;
}) {
  const { due, recent, saved, updated } = collectWorkboardItems(workspaceId, docs, visits, favorites, reviewDue);
  if (![due, recent, saved, updated].some((items) => items.length > 0)) return null;
  return (
    <div aria-label="空间摘要" className="nt-workboard">
      {due.length > 0 && (
        <WorkboardSection name="待复审" icon={<Activity size={15} className="text-status-wip" aria-hidden="true" />}>
          {due.map((doc) => {
            const review = reviews.get(doc.id);
            const reason = describeReviewReason(review?.reason);
            const dueDate = review?.expiresAt || doc.reviewAt;
            return (
              <DocRow key={doc.id} doc={doc} onSelectDoc={onSelectDoc}
                detail={reason || (dueDate ? <WorkboardTime date={dueDate} label="复审到期" /> : undefined)} />
            );
          })}
        </WorkboardSection>
      )}
      {recent.length > 0 && (
        <WorkboardSection name="最近访问" icon={<History size={15} aria-hidden="true" />}>
          {recent.map(({ doc, visitedAt }) => (
            <DocRow key={doc.id} doc={doc} onSelectDoc={onSelectDoc}
              detail={<WorkboardTime date={new Date(visitedAt).toISOString()} label="本机访问" />} />
          ))}
        </WorkboardSection>
      )}
      {saved.length > 0 && (
        <WorkboardSection name="常用收藏" icon={<Star size={15} aria-hidden="true" />}>
          {saved.map((doc) => <DocRow key={doc.id} doc={doc} onSelectDoc={onSelectDoc} />)}
        </WorkboardSection>
      )}
      {updated.length > 0 && (
        <WorkboardSection name="最近更新" icon={<Clock3 size={15} aria-hidden="true" />}>
          {updated.map((doc) => (
            <DocRow key={doc.id} doc={doc} onSelectDoc={onSelectDoc}
              detail={<WorkboardTime date={doc.updatedAt} label="文档更新" />} />
          ))}
        </WorkboardSection>
      )}
    </div>
  );
}
