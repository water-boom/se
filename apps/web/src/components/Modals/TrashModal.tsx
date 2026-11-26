import React, { useState, useEffect } from 'react';
import { X, Trash2, RotateCcw, AlertTriangle, FileText } from 'lucide-react';
import { kbStore, TrashItem } from '../../services/knowledgeBaseStore';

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
      if (activeWs?.id) {
        kbStore.loadTrash(activeWs.id).then((list) => {
          setTrashItems([...list]);
        }).catch((err) => {
          setError(`获取回收站失败：${err instanceof Error ? err.message : '请稍后重试'}`);
        });
      } else {
        setTrashItems(kbStore.getTrash());
      }
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const refresh = () => setTrashItems(kbStore.getTrash());

  const runMutation = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await action(); refresh(); onRestored?.(); }
    catch (err) { setError(`操作失败：${err instanceof Error ? err.message : '请稍后重试'}`); }
    finally { setBusy(false); }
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
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm animate-in fade-in duration-150 overscroll-contain"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trash-modal-title"
        className="nt-popover w-full max-w-lg rounded-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--nt-line)] bg-[var(--nt-surface)]">
          <div className="flex items-center gap-2">
            <Trash2 size={16} className="text-rose-500" aria-hidden="true" />
            <h2 id="trash-modal-title" className="text-sm font-semibold text-[var(--nt-ink)]">回收站</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭回收站"
            className="nt-icon-btn p-1"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        {/* Info Banner */}
        <div className="bg-[var(--nt-surface)] px-6 py-3 border-b border-[var(--nt-line)] text-xs text-[var(--nt-muted)] flex items-center gap-2">
          <AlertTriangle size={15} className="text-amber-500 flex-shrink-0" />
          <span>
            <strong className="text-[var(--nt-ink)]">恢复提示</strong>：恢复文档时，若原先的上级文件夹已被删除，该文档将自动安全放回知识库根目录。
          </span>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4 overflow-y-auto max-h-[calc(85vh-150px)]">
          {error && <p role="alert" className="text-xs text-rose-500 bg-rose-500/10 p-2.5 rounded-lg border border-rose-500/30">{error}</p>}
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--nt-subtle)] font-semibold uppercase tracking-wider">
              已删除文档 ({trashItems.length})
            </span>
            {trashItems.length > 0 && (
              <button
                type="button"
                onClick={handlePurgeAll}
                disabled={busy}
                className="text-xs text-rose-500 hover:underline disabled:opacity-40 font-semibold flex items-center gap-1 transition-colors"
              >
                <Trash2 size={12} />
                <span>清空回收站</span>
              </button>
            )}
          </div>

          {trashItems.length === 0 ? (
            <div className="text-center py-12 text-xs text-[var(--nt-subtle)] border border-dashed border-[var(--nt-line)] rounded-xl bg-[var(--nt-surface)]">
              回收站为空，暂无已删除的文档
            </div>
          ) : (
            <div className="space-y-2">
              {trashItems.map((item) => (
                <div
                  key={item.id}
                  className="p-3 bg-[var(--nt-surface)] border border-[var(--nt-line)] rounded-xl flex items-center justify-between text-xs hover:border-[var(--nt-accent)] transition-colors"
                >
                  <div className="space-y-1 min-w-0 pr-3">
                    <div className="flex items-center gap-2 font-semibold text-[var(--nt-ink)] truncate">
                      <FileText size={14} className="text-[var(--nt-accent)] flex-shrink-0" />
                      <span className="truncate">{item.title || '无标题文档'}</span>
                    </div>
                    <div className="text-[11px] text-[var(--nt-muted)] flex items-center gap-3">
                      <span>删除时间: {new Date(item.deletedAt).toLocaleString()}</span>
                      <span className="truncate">原位置: {item.treePath === '/' ? '根目录' : item.treePath}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRestore(item.id)}
                      disabled={busy}
                      className="px-2.5 py-1 bg-[var(--nt-accent-soft)] hover:bg-[var(--nt-active)] text-[var(--nt-accent)] disabled:opacity-40 rounded-lg font-semibold flex items-center gap-1 transition-colors"
                      title="恢复此文档"
                    >
                      <RotateCcw size={12} />
                      <span>恢复</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePurgeSingle(item.id)}
                      disabled={busy}
                      className="p-1 hover:bg-rose-500/15 text-[var(--nt-subtle)] hover:text-rose-500 disabled:opacity-40 rounded-md transition-colors"
                      title="永久删除"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-[var(--nt-line)] bg-[var(--nt-surface)] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs text-[var(--nt-ink)] font-medium hover:bg-[var(--nt-hover)] rounded-lg transition-colors"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
