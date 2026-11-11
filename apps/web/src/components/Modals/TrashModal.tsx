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
    if (confirm('确定要彻底粉碎此文档吗？物理删除后将无法恢复。')) {
      void runMutation(() => kbStore.purgeTrash(id));
    }
  };

  const handlePurgeAll = () => {
    if (confirm('警告：确定要一键清空回收站吗？所有文档快照将被物理彻底粉碎。')) {
      void runMutation(() => kbStore.purgeTrash());
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className="w-full max-w-lg bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <Trash2 size={18} className="text-red-600" />
            <h2 className="text-base font-semibold text-gray-900">回收站与孤儿自愈恢复</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-gray-100 rounded text-gray-400 hover:text-gray-600"
          >
            <X size={16} />
          </button>
        </div>

        {/* Info Banner */}
        <div className="bg-amber-50 px-6 py-2.5 border-b border-amber-200 text-xs text-amber-800 flex items-center gap-2">
          <AlertTriangle size={15} className="text-amber-600 flex-shrink-0" />
          <span>
            <strong>孤儿自愈铁律 (BR-06)</strong>：恢复文档时，若原父级已彻底粉碎或仍在回收站中，系统将自动安全归位于空间根目录。
          </span>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4 overflow-y-auto max-h-[calc(85vh-150px)]">
          {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
          <div className="flex items-center justify-between">
            <span className="text-xs text-gray-500 font-medium">
              已软删除文档 ({trashItems.length})
            </span>
            {trashItems.length > 0 && (
              <button
                type="button"
                onClick={handlePurgeAll}
                disabled={busy}
                className="text-xs text-red-600 hover:text-red-700 font-medium flex items-center gap-1"
              >
                <Trash2 size={12} />
                <span>一键清空回收站</span>
              </button>
            )}
          </div>

          {trashItems.length === 0 ? (
            <div className="text-center py-12 text-xs text-gray-400 border border-dashed border-gray-200 rounded-lg">
              回收站空空如也，暂无已删除页面
            </div>
          ) : (
            <div className="space-y-2">
              {trashItems.map((item) => (
                <div
                  key={item.id}
                  className="p-3 bg-white border border-gray-200 rounded-lg flex items-center justify-between text-xs hover:border-gray-300 transition-colors"
                >
                  <div className="space-y-1 min-w-0 pr-3">
                    <div className="flex items-center gap-2 font-medium text-gray-800 truncate">
                      <FileText size={15} className="text-gray-400 flex-shrink-0" />
                      <span className="truncate">{item.title}</span>
                    </div>
                    <div className="text-[11px] text-gray-400 flex items-center gap-3">
                      <span>删除时间: {new Date(item.deletedAt).toLocaleString()}</span>
                      <span className="truncate">原路径: {item.treePath}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRestore(item.id)}
                      disabled={busy}
                      className="px-2.5 py-1 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded font-medium flex items-center gap-1 transition-colors"
                      title="恢复此文档 (触发孤儿自愈)"
                    >
                      <RotateCcw size={12} />
                      <span>恢复</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePurgeSingle(item.id)}
                      disabled={busy}
                      className="p-1 hover:bg-red-50 text-gray-400 hover:text-red-600 rounded transition-colors"
                      title="彻底粉碎"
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
        <div className="px-6 py-3 border-t border-gray-100 bg-gray-50 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs text-gray-600 hover:bg-gray-200 rounded-md transition-colors"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
