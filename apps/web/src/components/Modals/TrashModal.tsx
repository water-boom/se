import { UserRole } from '@syncnote/shared';
import React, { useState, useEffect } from 'react';
import { X, Trash2, RotateCcw, AlertTriangle, FileText } from 'lucide-react';
import { kbStore, TrashItem } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { Dialog, DialogContent, DialogTitle, Button, ScrollArea, ConfirmDialog } from '../ui';

export interface TrashModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRestored?: () => void;
}

export const TrashModal: React.FC<TrashModalProps> = ({
  isOpen,
  onClose,
  onRestored,
}) => {
  const role = kbStore.getActiveWorkspace()?.role;
  const canPurge = role === UserRole.OWNER || role === UserRole.ADMIN;
  const canRestore = canPurge || role === UserRole.EDITOR;
  const [trashItems, setTrashItems] = useState<TrashItem[]>(() => kbStore.getTrash());
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmTarget, setConfirmTarget] = useState<{ mode: 'single' | 'all'; item?: TrashItem } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setError('');
    const activeWs = kbStore.getActiveWorkspace();
    if (activeWs?.id && apiClient.getToken()) {
      setLoading(true);
      kbStore
        .loadTrash(activeWs.id)
        .then((list) => {
          if (active) setTrashItems([...list]);
        })
        .catch((err) => {
          if (active) setError(`获取回收站失败：${err instanceof Error ? err.message : '请稍后重试'}`);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      setTrashItems(kbStore.getTrash());
      setLoading(false);
    }
    return () => {
      active = false;
    };
  }, [isOpen]);

  const refresh = () => setTrashItems(kbStore.getTrash());

  const runMutation = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      refresh();
      onRestored?.();
    } catch (err) {
      setError(`操作失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = (id: string) => {
    void runMutation(() => kbStore.restoreTrash(id));
  };

  const handlePurgeSingle = (item: TrashItem) => {
    setConfirmTarget({ mode: 'single', item });
  };

  const handlePurgeAll = () => {
    setConfirmTarget({ mode: 'all' });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2">
            <Trash2 size={15} className="text-rose-600 dark:text-rose-400" aria-hidden="true" />
            <DialogTitle className="text-sm font-semibold text-ink">回收站</DialogTitle>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="关闭回收站">
            <X size={15} />
          </Button>
        </div>

        <div className="flex items-center gap-2 border-b border-line bg-sidebar px-6 py-3 text-xs text-ink-muted">
          <AlertTriangle size={14} className="shrink-0 text-status-wip" />
          <span>
            <strong className="font-medium text-ink">恢复提示</strong>
            ：若原上级文件夹已删除，恢复的文档将自动安全放回空间根目录。
          </span>
        </div>

        <ScrollArea className="max-h-[60vh]">
          <div className="space-y-4 p-6">
            {error && (
              <p
                role="alert"
                className="rounded-md border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-400"
              >
                {error}
              </p>
            )}

            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
                已删除文稿 ({trashItems.length})
              </span>
              {canPurge && trashItems.length > 0 && (
                <button
                  type="button"
                  onClick={handlePurgeAll}
                  disabled={busy || loading}
                  className="flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline disabled:opacity-40"
                >
                  <Trash2 size={12} />
                  <span>清空回收站</span>
                </button>
              )}
            </div>

            {loading ? (
              <div role="status" className="rounded-lg border border-dashed border-line bg-surface py-12 text-center text-xs text-ink-subtle">
                正在加载回收站文稿…
              </div>
            ) : trashItems.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line bg-surface py-12 text-center text-xs text-ink-subtle">
                回收站为空，暂无已删除文稿
              </div>
            ) : (
              <div className="space-y-2">
                {trashItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-lg border border-line bg-surface p-3 text-xs transition-colors hover:border-line-strong"
                  >
                    <div className="min-w-0 space-y-1 pr-3">
                      <div className="flex items-center gap-2 truncate font-semibold text-ink">
                        <FileText size={14} className="shrink-0 text-accent" />
                        <span className="truncate">{item.title || '无标题文稿'}</span>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] text-ink-muted">
                        <span>删除于 {new Date(item.deletedAt).toLocaleString()}</span>
                        <span className="truncate">
                          原路径：{item.treePath === '/' ? '根目录' : item.treePath}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {canRestore && <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleRestore(item.id)}
                        disabled={busy}
                        className="h-7 px-2.5 text-accent"
                      >
                        <RotateCcw size={12} />
                        <span>恢复</span>
                      </Button>}

                      {canPurge && <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handlePurgeSingle(item)}
                        disabled={busy}
                        className="text-ink-subtle hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                        aria-label={`永久删除 ${item.title || '无标题文稿'}`}
                        title="永久删除"
                      >
                        <Trash2 size={13} />
                      </Button>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </ScrollArea>

        <div className="flex items-center justify-end border-t border-line px-6 py-3">
          <Button variant="ghost" onClick={onClose}>
            完成
          </Button>
        </div>
      </DialogContent>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        onOpenChange={(open) => {
          if (!open) setConfirmTarget(null);
        }}
        title={confirmTarget?.mode === 'all' ? '清空回收站' : '永久删除文档'}
        description={
          confirmTarget?.mode === 'all'
            ? `确定要彻底清空回收站内全部 ${trashItems.length} 篇文档吗？粉碎后所有相关数据与独占附件将无法找回。`
            : `确定要永久删除《${confirmTarget?.item?.title || '无标题文稿'}》吗？删除后将无法找回。`
        }
        confirmText={confirmTarget?.mode === 'all' ? '确认清空' : '永久删除'}
        onConfirm={async () => {
          if (!confirmTarget) return;
          if (confirmTarget.mode === 'all') {
            await runMutation(() => kbStore.purgeTrash());
          } else if (confirmTarget.item) {
            const targetId = confirmTarget.item.id;
            await runMutation(() => kbStore.purgeTrash(targetId));
          }
        }}
      />
    </Dialog>
  );
};
