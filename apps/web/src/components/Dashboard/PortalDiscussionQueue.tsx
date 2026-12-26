import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquareText, RotateCw } from 'lucide-react';
import type { UserRole } from '@syncnote/shared';
import { apiClient } from '../../services/apiClient';
import { kbStore, type ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { Button, SegmentedControl } from '../ui';
import {
  PORTAL_DISCUSSION_BATCH_SIZE,
  scanPortalDiscussions,
  type PortalDiscussionOutcome,
} from './portalDiscussions';
import { formatIndexDate } from './portalIndex';

const READ_TIMEOUT_MS = 10_000;
type DiscussionView = 'open' | 'mine';

function readDiscussionForQueue(id: string, batchSignal: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = window.setTimeout(abort, READ_TIMEOUT_MS);
  batchSignal.addEventListener('abort', abort, { once: true });
  if (batchSignal.aborted) abort();
  return apiClient.getComments(id, controller.signal).finally(() => {
    window.clearTimeout(timeout);
    batchSignal.removeEventListener('abort', abort);
  });
}

interface PortalDiscussionQueueProps {
  panelId: string;
  docs: ExtendedDocNode[];
  online: boolean;
  workspaceId?: string;
  role?: UserRole;
  userId?: string;
  onOpenDocDiscussion: (docId: string) => void;
}

export function PortalDiscussionQueue({
  panelId,
  docs,
  online,
  workspaceId,
  role,
  userId,
  onOpenDocDiscussion,
}: PortalDiscussionQueueProps) {
  const [entries, setEntries] = useState<ReadonlyMap<string, PortalDiscussionOutcome>>(() => new Map());
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<DiscussionView>('open');
  const request = useRef<AbortController | null>(null);
  const sortedDocs = useMemo(
    () =>
      docs
        .filter((item) => item.workspaceId === workspaceId)
        .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)),
    [docs, workspaceId],
  );
  const docsRef = useRef(sortedDocs);
  docsRef.current = sortedDocs;

  function start(docIds: string[], replace = false) {
    if (!online || !workspaceId || docIds.length === 0 || request.current) return;
    const inCurrentScope = () => {
      const workspace = kbStore.getActiveWorkspace();
      return (
        workspace?.id === workspaceId && workspace?.role === role && apiClient.getCurrentUser()?.id === userId
      );
    };
    const controller = new AbortController();
    request.current = controller;
    if (replace) setEntries(new Map());
    setBusy(true);
    const visibleIds = new Set(docsRef.current.map((doc) => doc.id));
    const candidates = docIds.filter((id) => visibleIds.has(id));
    void scanPortalDiscussions(candidates, readDiscussionForQueue, controller.signal, inCurrentScope, userId)
      .then((outcomes) => {
        if (!controller.signal.aborted && request.current === controller && inCurrentScope()) {
          setEntries((previous) => {
            const next = new Map(previous);
            for (const item of outcomes) next.set(item.docId, item);
            return next;
          });
        }
      })
      .finally(() => {
        if (request.current !== controller) return;
        request.current = null;
        setBusy(false);
      });
  }

  useEffect(() => {
    if (online) start(docsRef.current.map((doc) => doc.id));
    return () => {
      request.current?.abort();
      request.current = null;
    };
    // The parent remounts on any identity or visible-id change. Title/metadata edits
    // don't restart a scan, and turning the panel off cancels it rather than caching it.
  }, [online]);

  const readCount = sortedDocs.filter((doc) => entries.get(doc.id)?.status === 'ok').length;
  const failed = sortedDocs.flatMap((doc) => (entries.get(doc.id)?.status === 'failed' ? [doc.id] : []));
  const notRead = sortedDocs.flatMap((doc) => (entries.has(doc.id) ? [] : [doc.id]));
  const visible = sortedDocs.flatMap((doc) => {
    const item = entries.get(doc.id);
    if (item?.status !== 'ok') return [];
    if (view === 'mine') {
      return item.mine ? [{
        doc, preview: item.mine.preview, count: item.mine.threads,
        timestamp: item.mine.lastParticipatedAt, resolved: item.mine.resolved,
      }] : [];
    }
    return item.unresolved > 0 && item.preview ? [{
      doc, preview: item.preview, count: item.unresolved,
      timestamp: item.preview.startedAt, resolved: false,
    }] : [];
  }).sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0));
  const threadCount = visible.reduce((count, item) => count + item.count, 0);
  const headingId = `${panelId}-heading`;

  return (
    <section id={panelId} aria-labelledby={headingId} className="nt-portal-discussion-queue">
      <div className="nt-portal-discussion-head">
        <div className="min-w-0 flex-1 basis-[200px]">
          <h3 id={headingId}>
            <MessageSquareText size={15} aria-hidden="true" /> 讨论动态
          </h3>
          <p>从当前空间最近更新的可见文档开始检查。</p>
        </div>
        {online && sortedDocs.length > 0 && !busy && readCount > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="noter-print-hide shrink-0"
            onClick={() =>
              start(
                sortedDocs.map((doc) => doc.id),
                true,
              )
            }
          >
            <RotateCw size={13} aria-hidden="true" /> 重新检查
          </Button>
        )}
      </div>
      <div className="mb-2 mt-2">
        <SegmentedControl<DiscussionView>
          ariaLabel="讨论查看范围"
          size="sm"
          options={[{ value: 'open', label: '待解决' }, { value: 'mine', label: '我参与的讨论' }]}
          value={view}
          onValueChange={setView}
        />
        {view === 'mine' && <p className="mt-1 text-xs text-ink-muted">仅汇总已读取文档中，你发起或回复过的讨论。</p>}
      </div>
      <p role="status" className="nt-portal-discussion-progress">
        {!online ? (
          '离线时不能检查当前讨论。'
        ) : sortedDocs.length === 0 ? (
          '当前空间没有可检查的文档。'
        ) : (
          <>
            {busy ? '正在检查 · ' : ''}
            已读取 {readCount}/{sortedDocs.length} 篇{readCount > 0 ? ` · ${threadCount} 条${view === 'mine' ? '我参与的讨论' : '待解决'}` : ''}
            {failed.length > 0 ? ` · ${failed.length} 篇读取失败` : ''}
          </>
        )}
      </p>
      {online && visible.length > 0 && (
        <ul className="nt-portal-discussion-list">
          {visible.map(({ doc, preview, count, timestamp, resolved }) => {
            const docTitle = doc.title?.trim() || '未命名知识页';
            return (
              <li key={doc.id}>
                <div className="min-w-0 flex-1 basis-[200px]">
                  <div className="nt-portal-discussion-title">
                    <strong>{docTitle}</strong>
                    <span>{count} 条{view === 'mine' ? '我参与的讨论' : '待解决'}</span>
                  </div>
                  <p className="nt-portal-discussion-excerpt">{preview.excerpt}</p>
                  <p className="nt-portal-discussion-meta">
                    {preview.author}
                    {formatIndexDate(timestamp) && (
                      <time dateTime={timestamp} title={view === 'mine' ? '你最近参与这条讨论的日期' : '讨论发起日期'}>
                        {formatIndexDate(timestamp)}
                      </time>
                    )}
                    {view === 'mine' && <span>{resolved ? '已解决' : '待解决'}</span>}
                    <span>{preview.replyCount ? `${preview.replyCount} 条回复` : '尚无回复'}</span>
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="noter-print-hide shrink-0"
                  aria-label={`打开讨论：${docTitle}`}
                  onClick={() => onOpenDocDiscussion(doc.id)}
                >
                  打开讨论
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {online && !busy && sortedDocs.length > 0 && visible.length === 0 && (
        <p className="nt-portal-discussion-progress">
          {readCount === sortedDocs.length
            ? view === 'mine' ? '这些可见文档中没有你发起或回复的讨论。' : '可见文档中没有待解决讨论。'
            : readCount > 0
              ? '已读文档中暂未发现，尚不能判断其余文档。'
              : '还没有取得讨论数据，请重试。'}
        </p>
      )}
      {online && ((notRead.length > 0 && !busy) || failed.length > 0) && (
        <div className="nt-portal-discussion-actions noter-print-hide">
          {notRead.length > 0 && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => start(notRead)}>
              继续检查 {Math.min(PORTAL_DISCUSSION_BATCH_SIZE, notRead.length)} 篇
            </Button>
          )}
          {failed.length > 0 && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => start(failed)}>
              重试失败项
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
