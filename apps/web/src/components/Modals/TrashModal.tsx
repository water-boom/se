import { DocPermission, UserRole, isAtLeastEdit, isDocAdmin } from '@syncnote/shared';
import { useEffect, useId, useMemo, useState } from 'react';
import { X, Trash2, RotateCcw, FileText, Search } from 'lucide-react';
import { kbStore, type TrashItem } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import { Dialog, DialogContent, DialogTitle, Button, Input, ConfirmDialog } from '../ui';

export interface TrashModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRestored?: () => void;
}

/** Emptying the workspace is role-based; individual mutations respect known document overrides. */
export function trashActions(role: UserRole | undefined, permission: DocPermission) {
  const empty = role === UserRole.OWNER || role === UserRole.ADMIN;
  return { empty, restore: Boolean(role) && isAtLeastEdit(permission), purge: empty && isDocAdmin(permission) };
}

export function TrashModal(props: TrashModalProps) {
  const workspace = kbStore.getActiveWorkspace();
  return props.isOpen ? <WorkspaceTrash key={workspace?.id} {...props} workspace={workspace} /> : null;
}

function WorkspaceTrash({ workspace, onClose, onRestored }: TrashModalProps & {
  workspace: ReturnType<typeof kbStore.getActiveWorkspace>;
}) {
  const workspaceId = workspace?.id;
  const online = Boolean(workspaceId && apiClient.getToken() && !kbStore.getIsDemoMode());
  const [items, setItems] = useState<TrashItem[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(online);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [confirmation, setConfirmation] = useState<TrashItem | 'all' | null>(null);
  const searchId = useId();
  const canEmpty = online && trashActions(workspace?.role, DocPermission.NONE).empty;
  const text = query.trim().toLocaleLowerCase();
  const filtered = useMemo(() => text
    ? items.filter(({ title }) => (title || '未命名知识页').toLocaleLowerCase().includes(text))
    : items, [items, text]);
  const itemNames = useMemo(() => new Map(items.map((item) => [item.id, item.title])), [items]);

  useEffect(() => {
    if (!online || !workspaceId) {
      setLoading(false);
      setItems([]);
      return;
    }
    let current = true;
    setLoading(true);
    setError('');
    void kbStore.loadTrash(workspaceId).then((list) => {
      if (current) setItems(list.filter((item) => item.workspaceId === workspaceId));
    }).catch((err) => {
      if (current) {
        setItems([]);
        setError(formatApiErrorMessage(err, '回收站读取失败。'));
      }
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [online, workspaceId, attempt]);

  const change = async (operation: 'restore' | 'purge' | 'empty', item?: TrashItem) => {
    if (busy || loading || !online || kbStore.getActiveWorkspace()?.id !== workspaceId) return;
    const actions = trashActions(kbStore.getActiveWorkspace()?.role,
      item ? (item.effectivePermission ?? kbStore.getDocEffectivePermission(item.id)) : DocPermission.NONE);
    if (!actions[operation] || (operation !== 'empty' && (!item || item.workspaceId !== workspaceId))) return;
    setError('');
    setNotice('');
    setBusy(item?.id || 'all');
    try {
      if (operation === 'restore' && item) await kbStore.restoreTrash(item.id);
      else if (operation === 'purge' && item) await kbStore.purgeTrash(item.id);
      else if (operation === 'empty') await kbStore.purgeTrash();
      if (kbStore.getActiveWorkspace()?.id !== workspaceId) return;
      setNotice(operation === 'restore' ? '已恢复所选文档及其子页。' : operation === 'empty' ? '回收站已清空。' : '所选文档已永久删除。');
      setItems([]);
      setLoading(true);
      setAttempt((n) => n + 1);
      onRestored?.();
    } catch (err) {
      setError(formatApiErrorMessage(err, '操作未完成，请重试。'));
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent aria-describedby={undefined}
          className="flex max-h-[88dvh] max-w-xl flex-col overflow-hidden rounded-xl bg-surface p-0 text-[13px]">
          <header className="flex shrink-0 items-start justify-between gap-2 border-b border-line px-4 py-4 sm:px-6">
            <div className="min-w-0 border-l-2 border-accent pl-3">
              <DialogTitle className="text-base font-semibold text-ink">回收站</DialogTitle>
              <p className="mt-1 truncate text-ink-muted" title={workspace?.name}>{workspace?.name || '未选择工作空间'}</p>
            </div>
            <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="关闭回收站" onClick={onClose}>
              <X size={17} aria-hidden="true" />
            </Button>
          </header>
          {notice && <p role="status" className="mt-4 px-4 text-ink-muted sm:px-6">{notice}</p>}
          {error && (
            <div role="alert" className="mt-4 flex items-center justify-between gap-3 px-4 text-status-danger sm:px-6">
              {error}<Button variant="outline" onClick={() => setAttempt((n) => n + 1)} disabled={Boolean(busy)}>重新加载</Button>
            </div>
          )}
          {!online ? (
            <p role="status" className="px-5 py-10 text-center text-ink-muted">连接工作空间后可查看回收站。</p>
          ) : loading ? (
            <p role="status" className="px-5 py-10 text-center text-ink-muted">正在读取回收站…</p>
          ) : !items.length ? (
            !error && <div className="flex flex-col items-center gap-3 py-12 text-ink-muted">
              <Trash2 size={24} strokeWidth={1.5} aria-hidden="true" />
              <p role="status">暂无可见的已删除文档。</p>
            </div>
          ) : (
            <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="font-medium text-ink-muted" aria-live="polite">
                  {text ? '匹配 ' + filtered.length + ' / ' : '可见文档 '}{items.length} 篇
                </span>
                <div className="relative min-w-0 flex-[0_1_230px]">
                  <label htmlFor={searchId} className="sr-only">按标题查找已删除文档</label>
                  <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted" />
                  <Input id={searchId} type="search" placeholder="查找已删除文档" className="h-9 pl-8" autoComplete="off"
                    value={query} onChange={(event) => setQuery(event.target.value)} />
                </div>
              </div>
              {items.some((item) => trashActions(workspace?.role, item.effectivePermission ?? kbStore.getDocEffectivePermission(item.id)).restore) && (
                <p className="mt-3 text-xs leading-relaxed text-ink-muted">恢复包含下级页面。若原上级已删除，文档将移至空间根目录。</p>
              )}
              {!filtered.length && (
                <div className="py-7 text-center text-ink-muted">
                  没有匹配的文档。<Button variant="ghost" onClick={() => setQuery('')}>清除筛选</Button>
                </div>
              )}
              <ul className="mt-3 divide-y divide-line">
                {filtered.map((item) => {
                  const actions = trashActions(workspace?.role, item.effectivePermission ?? kbStore.getDocEffectivePermission(item.id));
                  const parent = item.parentId ? itemNames.get(item.parentId) || kbStore.findDoc(item.parentId)?.title : null;
                  const title = item.title || '未命名知识页';
                  const date = new Date(item.deletedAt);
                  return (
                    <li key={item.id} className="flex items-center gap-2 py-3">
                      <FileText size={16} className="hidden shrink-0 text-ink-muted sm:block" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 font-medium [overflow-wrap:anywhere]" title={title}>{title}</p>
                        <p className="mt-1 truncate text-xs text-ink-muted">
                          {item.parentId ? parent || '原上级不可见' : '空间根目录'}
                          {Number.isFinite(date.getTime()) && <time dateTime={item.deletedAt}> · {date.toLocaleDateString('zh-CN')} 删除</time>}
                        </p>
                      </div>
                      {actions.restore && (
                        <Button variant="outline" className="h-10 sm:h-9" onClick={() => void change('restore', item)}
                          disabled={Boolean(busy)} aria-label={'恢复 ' + title}>
                          <RotateCcw size={14} aria-hidden="true" />恢复
                        </Button>
                      )}
                      {actions.purge && (
                        <Button variant="ghost" size="icon" className="h-10 w-10 text-status-danger sm:h-9 sm:w-9"
                          disabled={Boolean(busy)} aria-label={'永久删除 ' + title} title="永久删除" onClick={() => setConfirmation(item)}>
                          <Trash2 size={15} aria-hidden="true" />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <footer className="flex items-center justify-between gap-3 border-t border-line bg-sidebar px-4 py-3 sm:px-6">
            {canEmpty && Boolean(items.length) && !loading && !text && (
              <Button variant="ghost" className="h-9 text-status-danger" disabled={Boolean(busy)} onClick={() => setConfirmation('all')}>
                清空回收站
              </Button>
            )}
            <Button variant="outline" className="ml-auto h-9" onClick={onClose}>完成</Button>
          </footer>
        </DialogContent>
      </Dialog>
      {confirmation && (
        <ConfirmDialog open onOpenChange={(open) => { if (!open) setConfirmation(null); }}
          title={confirmation === 'all' ? '清空整个空间的回收站？' : '永久删除文档及其子页？'}
          description={confirmation === 'all'
            ? '这会永久删除《' + workspace?.name + '》回收站内的全部文档，包括列表中不可见的受限文档。此操作无法撤销。'
            : '《' + (confirmation.title || '未命名知识页') + '》及其所有下级页面将永久删除。此操作无法撤销。'}
          confirmText={confirmation === 'all' ? '确认清空' : '永久删除'}
          onConfirm={() => confirmation === 'all' ? change('empty') : change('purge', confirmation)} />
      )}
    </>
  );
}
