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
        className="w-full max-w-lg bg-white rounded-2xl shadow-[0_20px_60px_-15px_rgba(28,63,45,0.22)] border border-[#e2e8e1] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e2e8e1]">
          <div className="flex items-center gap-2">
            <Trash2 size={16} className="text-rose-500" aria-hidden="true" />
            <h2 id="trash-modal-title" className="text-sm font-semibold text-[#203d32]">回收站</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭回收站"
            className="p-1 hover:bg-[#e6f0e8] rounded-md text-[#78867d] hover:text-[#203d32] transition-colors duration-150"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        {/* Info Banner */}
        <div className="bg-[#f7f9f5] px-6 py-3 border-b border-[#e2e8e1] text-xs text-[#78867d] flex items-center gap-2">
          <AlertTriangle size={15} className="text-amber-600 flex-shrink-0" />
          <span>
            <strong className="text-[#203d32]">恢复提示</strong>：恢复文档时，若原先的上级文件夹已被删除，该文档将自动安全放回知识库根目录。
          </span>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4 overflow-y-auto max-h-[calc(85vh-150px)]">
          {error && <p role="alert" className="text-xs text-red-600 bg-red-50 p-2.5 rounded-lg border border-red-200">{error}</p>}
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#78867d] font-semibold uppercase tracking-wider">
              已删除文档 ({trashItems.length})
            </span>
            {trashItems.length > 0 && (
              <button
                type="button"
                onClick={handlePurgeAll}
                disabled={busy}
                className="text-xs text-rose-600 hover:text-rose-700 hover:underline disabled:opacity-40 font-semibold flex items-center gap-1 transition-colors"
              >
                <Trash2 size={12} />
                <span>清空回收站</span>
              </button>
            )}
          </div>

          {trashItems.length === 0 ? (
            <div className="text-center py-12 text-xs text-[#78867d] border border-dashed border-[#e2e8e1] rounded-xl bg-[#f7f9f5]/50">
              回收站为空，暂无已删除的文档
            </div>
          ) : (
            <div className="space-y-2">
              {trashItems.map((item) => (
                <div
                  key={item.id}
                  className="p-3 bg-white border border-[#e2e8e1] rounded-xl flex items-center justify-between text-xs hover:border-[#287d6740] transition-colors shadow-2xs"
                >
                  <div className="space-y-1 min-w-0 pr-3">
                    <div className="flex items-center gap-2 font-semibold text-[#203d32] truncate">
                      <FileText size={14} className="text-[#287d67] flex-shrink-0" />
                      <span className="truncate">{item.title || '无标题文档'}</span>
                    </div>
                    <div className="text-[11px] text-[#78867d] flex items-center gap-3">
                      <span>删除时间: {new Date(item.deletedAt).toLocaleString()}</span>
                      <span className="truncate">原位置: {item.treePath === '/' ? '根目录' : item.treePath}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRestore(item.id)}
                      disabled={busy}
                      className="px-2.5 py-1 bg-[#e6f0e8] hover:bg-[#dceddf] text-[#195a47] disabled:opacity-40 rounded-lg font-semibold flex items-center gap-1 transition-colors"
                      title="恢复此文档"
                    >
                      <RotateCcw size={12} />
                      <span>恢复</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePurgeSingle(item.id)}
                      disabled={busy}
                      className="p-1 hover:bg-rose-50 text-[#78867d] hover:text-rose-600 disabled:opacity-40 rounded-md transition-colors"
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
        <div className="px-6 py-3 border-t border-[#e2e8e1] bg-[#f7f9f5] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs text-[#203d32] font-medium hover:bg-[#e6f0e8] rounded-lg transition-colors"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
