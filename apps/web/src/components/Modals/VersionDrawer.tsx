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
        className="w-full max-w-2xl bg-white h-full shadow-[0_8px_24px_rgba(15,15,15,0.12)] flex flex-col border-l border-[#e9e7e4]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e9e7e4]">
          <div className="flex items-center gap-2">
            <History size={16} className="text-[#787774]" />
            <h2 className="text-sm font-semibold text-[#37352f]">历史版本与里程碑快照</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-[#efedea] rounded text-[#787774] hover:text-[#37352f] transition-colors duration-150"
          >
            <X size={15} />
          </button>
        </div>

        {/* Drawer Body: Two Column layout (Versions list & Preview) */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left: Versions Timeline */}
          <div className="w-64 border-r border-[#e9e7e4] flex flex-col bg-[#f7f6f3]">
            {/* Create Snapshot Button */}
            <div className="p-3 border-b border-[#e9e7e4]">
              {isCreating ? (
                <form onSubmit={handleCreateSnapshot} className="space-y-2">
                  <input
                    type="text"
                    value={changeNote}
                    onChange={(e) => setChangeNote(e.target.value)}
                    placeholder="输入版本变更备注..."
                    className="w-full px-2 py-1.5 text-xs bg-white border border-[#e9e7e4] rounded outline-none focus:border-[#2383e2] text-[#37352f]"
                    autoFocus
                  />
                  <div className="flex items-center gap-1">
                    <button
                      type="submit"
                      className="flex-1 py-1 bg-[#2383e2] text-white rounded text-[11px] font-medium hover:bg-[#1a73e8] transition-colors duration-150"
                    >
                      确认创建
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCreating(false)}
                      className="px-2 py-1 bg-white border border-[#e9e7e4] text-[#787774] hover:bg-[#efedea] hover:text-[#37352f] rounded text-[11px] transition-colors duration-150"
                    >
                      取消
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsCreating(true)}
                  className="w-full py-1.5 px-3 bg-white border border-[#e9e7e4] hover:bg-[#efedea] rounded text-xs font-medium text-[#37352f] flex items-center justify-center gap-1.5 transition-colors duration-150"
                >
                  <Plus size={13} />
                  <span>打点里程碑快照</span>
                </button>
              )}
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {versions.length === 0 ? (
                <div className="text-xs text-[#9b9a97] py-8 text-center">暂无快照记录</div>
              ) : (
                versions.map((ver) => {
                  const isSelected = selectedVersion?.id === ver.id;
                  return (
                    <div
                      key={ver.id}
                      onClick={() => setSelectedVerId(ver.id)}
                      className={`p-2.5 rounded border text-xs cursor-pointer transition-colors duration-150 ${
                        isSelected
                          ? 'bg-[#efedea] border-[#d3d1cb]'
                          : 'bg-white border-[#e9e7e4] hover:bg-[#efedea]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold text-[#37352f]">
                        <span className="flex items-center gap-1 text-[#37352f]">
                          <span className="px-1.5 py-0.2 bg-[#efedea] rounded text-[10px] font-bold">
                            V{ver.versionNum}
                          </span>
                        </span>
                        <span className="text-[10px] text-[#9b9a97] font-normal">
                          {new Date(ver.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#787774] mt-1 line-clamp-1">
                        {ver.changeNote || '手动快照'}
                      </div>
                      <div className="flex items-center gap-1 text-[10px] text-[#9b9a97] mt-1">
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
