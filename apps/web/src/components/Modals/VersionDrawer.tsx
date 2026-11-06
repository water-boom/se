import React, { useState, useEffect } from 'react';
import { X, History, RotateCcw, Plus, User } from 'lucide-react';
import { DocumentVersionDetail } from '@syncnote/shared';
import { kbStore } from '../../services/knowledgeBaseStore';

export interface VersionDrawerProps {
  isOpen: boolean;
  docId: string;
  docTitle: string;
  onClose: () => void;
  onVersionRestored?: () => void;
}

export const VersionDrawer: React.FC<VersionDrawerProps> = ({
  isOpen,
  docId,
  onClose,
  onVersionRestored,
}) => {
  const [selectedVerId, setSelectedVerId] = useState<string | null>(null);
  const [changeNote, setChangeNote] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [versionList, setVersionList] = useState<DocumentVersionDetail[]>(() => kbStore.getVersions(docId));

  useEffect(() => {
    if (isOpen && docId) {
      kbStore.loadVersions(docId).then((v) => {
        setVersionList([...v]);
        if (v.length > 0 && !selectedVerId) {
          setSelectedVerId(v[0].id);
        }
      });
    }
  }, [isOpen, docId]);

  const versions: DocumentVersionDetail[] = versionList.length > 0 ? versionList : kbStore.getVersions(docId);
  const selectedVersion = versions.find((v) => v.id === selectedVerId) || versions[0];

  if (!isOpen) return null;

  const handleCreateSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    if (!changeNote.trim()) return;
    const v = kbStore.createVersion(docId, changeNote.trim());
    setChangeNote('');
    setIsCreating(false);
    setSelectedVerId(v.id);
  };

  const handleRestore = (ver: DocumentVersionDetail) => {
    if (confirm(`确定要将文档前向恢复至 V${ver.versionNum} 吗？系统将单调递增生成最新快照版本。`)) {
      kbStore.restoreVersion(docId, ver.id);
      onVersionRestored?.();
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/30 backdrop-blur-xs flex justify-end animate-in fade-in duration-150">
      <div
        className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col border-l border-gray-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <div className="flex items-center gap-2">
            <History size={18} className="text-purple-600" />
            <h2 className="text-base font-semibold text-gray-900">历史版本与里程碑快照</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-gray-100 rounded text-gray-400 hover:text-gray-600"
          >
            <X size={16} />
          </button>
        </div>

        {/* Drawer Body: Two Column layout (Versions list & Preview) */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left: Versions Timeline */}
          <div className="w-64 border-r border-gray-200 flex flex-col bg-gray-50/50">
            {/* Create Snapshot Button */}
            <div className="p-3 border-b border-gray-200">
              {isCreating ? (
                <form onSubmit={handleCreateSnapshot} className="space-y-2">
                  <input
                    type="text"
                    value={changeNote}
                    onChange={(e) => setChangeNote(e.target.value)}
                    placeholder="输入版本变更备注..."
                    className="w-full px-2 py-1.5 text-xs bg-white border border-blue-500 rounded outline-none"
                    autoFocus
                  />
                  <div className="flex items-center gap-1">
                    <button
                      type="submit"
                      className="flex-1 py-1 bg-purple-600 text-white rounded text-[11px] font-medium hover:bg-purple-700"
                    >
                      确认创建
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCreating(false)}
                      className="px-2 py-1 bg-gray-200 text-gray-700 rounded text-[11px] hover:bg-gray-300"
                    >
                      取消
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsCreating(true)}
                  className="w-full py-1.5 px-3 bg-white border border-gray-200 hover:border-purple-300 hover:bg-purple-50/50 rounded-md text-xs font-medium text-purple-700 flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                >
                  <Plus size={14} />
                  <span>打点里程碑快照</span>
                </button>
              )}
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {versions.length === 0 ? (
                <div className="text-xs text-gray-400 py-8 text-center">暂无快照记录</div>
              ) : (
                versions.map((ver) => {
                  const isSelected = selectedVersion?.id === ver.id;
                  return (
                    <div
                      key={ver.id}
                      onClick={() => setSelectedVerId(ver.id)}
                      className={`p-2.5 rounded-lg border text-xs cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-purple-50/80 border-purple-300 shadow-xs'
                          : 'bg-white border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold text-gray-800">
                        <span className="flex items-center gap-1 text-purple-700">
                          <span className="px-1.5 py-0.2 bg-purple-100 rounded text-[10px] font-bold">
                            V{ver.versionNum}
                          </span>
                        </span>
                        <span className="text-[10px] text-gray-400 font-normal">
                          {new Date(ver.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-600 mt-1 line-clamp-1">
                        {ver.changeNote || '手动快照'}
                      </div>
                      <div className="flex items-center gap-1 text-[10px] text-gray-400 mt-1">
                        <User size={10} />
                        <span>{ver.authorName}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Snapshot Preview */}
          <div className="flex-1 flex flex-col bg-white overflow-hidden">
            {selectedVersion ? (
              <>
                <div className="px-6 py-3 border-b border-gray-200 flex items-center justify-between bg-gray-50/30">
                  <div>
                    <div className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                      <span>V{selectedVersion.versionNum} 快照预览</span>
                      <span className="text-xs text-gray-400 font-normal">
                        ({new Date(selectedVersion.createdAt).toLocaleString()})
                      </span>
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      操作者: {selectedVersion.authorName} · 变更说明: {selectedVersion.changeNote || '无'}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRestore(selectedVersion)}
                    className="flex items-center gap-1 px-3 py-1.5 bg-purple-600 text-white rounded-md text-xs font-medium hover:bg-purple-700 transition-colors shadow-xs"
                    title="恢复此版本内容并单调递增生成新版本"
                  >
                    <RotateCcw size={13} />
                    <span>恢复至此版本</span>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6 font-mono text-xs text-gray-700 whitespace-pre-wrap bg-gray-50/20">
                  {selectedVersion.contentMd || '该快照为空'}
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-gray-400">
                请从左侧选择版本快照进行查阅
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
