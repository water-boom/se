import React, { useState, useEffect } from 'react';
import { X, Trash2, RotateCcw, AlertTriangle, FileText } from 'lucide-react';
import { kbStore, TrashItem } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { Dialog, DialogContent, DialogTitle, Button, ScrollArea } from '../ui';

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
  const [trashItems, setTrashItems] = useState<TrashItem[]>(() => kbStore.getTrash());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      const activeWs = kbStore.getActiveWorkspace();
      if (activeWs?.id && apiClient.getToken()) {
        kbStore
          .loadTrash(activeWs.id)
          .then((list) => setTrashItems([...list]))
          .catch((err) => {
            setError(`获取回收站失败：${err instanceof Error ? err.message : '请稍后重试'}`);
          });
      } else {
        setTrashItems(kbStore.getTrash());
      }
    }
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

  const handlePurgeSingle = (id: string) => {
    if (confirm('确定要永久删除此文档吗？删除后将无法找回。')) {
      void runMutation(() => kbStore.purgeTrash(id));
    }
  };

  const handlePurgeAll = () => {
    if (confirm('确定要清空回收站吗？回收站内的所有文档将被永久删除且无法恢复。')) {
      void runMutation(() => kbStore.purgeTrash());
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2">
            <Trash2 size={15} className="text-rose-500" aria-hidden="true" />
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
                className="rounded-md border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-500"
              >
                {error}
              </p>
            )}

            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
                已删除文稿 ({trashItems.length})
              </span>
              {trashItems.length > 0 && (
                <button
                  type="button"
                  onClick={handlePurgeAll}
                  disabled={busy}
                  className="flex items-center gap-1 text-xs font-medium text-rose-500 hover:underline disabled:opacity-40"
                >
                  <Trash2 size={12} />
                  <span>清空回收站</span>
                </button>
              )}
            </div>

            {trashItems.length === 0 ? (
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
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleRestore(item.id)}
                        disabled={busy}
                        className="h-7 px-2.5 text-accent"
                      >
                        <RotateCcw size={12} />
                        <span>恢复</span>
                      </Button>

                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handlePurgeSingle(item.id)}
                        disabled={busy}
                        className="text-ink-subtle hover:bg-rose-500/10 hover:text-rose-500"
                        title="永久删除"
                      >
                        <Trash2 size={13} />
                      </Button>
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
    </Dialog>
  );
};
