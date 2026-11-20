import React, { useState, useEffect } from 'react';
import { X, History, RotateCcw, Plus, User } from 'lucide-react';
import { DocumentVersionDetail } from '@syncnote/shared';
import { kbStore } from '../../services/knowledgeBaseStore';
import { FormulaText } from '../Editor/FormulaText';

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
  const [detail, setDetail] = useState<DocumentVersionDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen && docId) {
      let active = true;
      setSelectedVerId(null);
      setDetail(null);
      setError('');
      kbStore.loadVersions(docId).then((v) => {
        if (active) { setVersionList([...v]); setSelectedVerId(v[0]?.id || null); }
      }).catch((err) => {
        if (active) setError(`获取版本失败：${err instanceof Error ? err.message : '请稍后重试'}`);
      });
      return () => { active = false; };
    }
  }, [isOpen, docId]);

  useEffect(() => {
    if (!isOpen || !selectedVerId) return;
    let active = true;
    setDetail(null);
    kbStore.loadVersionDetail(docId, selectedVerId).then((result) => {
      if (active) setDetail(result);
    }).catch((err) => {
      if (active) setError(`读取版本内容失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    });
    return () => { active = false; };
  }, [isOpen, docId, selectedVerId]);

  const versions = versionList;
  const selectedVersion = versions.find((v) => v.id === selectedVerId) || versions[0];

  if (!isOpen) return null;

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changeNote.trim()) return;
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const v = await kbStore.createVersion(docId, changeNote.trim());
      setVersionList([...kbStore.getVersions(docId)]);
      setChangeNote('');
      setIsCreating(false);
      setSelectedVerId(v.id);
    } catch (err) { setError(`创建快照失败：${err instanceof Error ? err.message : '请稍后重试'}`); }
    finally { setBusy(false); }
  };

  const handleRestore = async (ver: DocumentVersionDetail) => {
    if (busy || !confirm(`恢复 V${ver.versionNum} 将生成新版本。当前在线编辑器可能覆盖恢复内容，请先停止协同编辑并备份内容。是否继续？`)) return;
    setBusy(true);
    setError('');
    try {
      await kbStore.restoreVersion(docId, ver.id);
      onVersionRestored?.();
      onClose();
    } catch (err) { setError(`恢复版本失败：${err instanceof Error ? err.message : '请稍后重试'}`); }
    finally { setBusy(false); }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 overflow-hidden bg-black/30 backdrop-blur-xs flex justify-end animate-in fade-in duration-150 overscroll-contain"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="version-drawer-title"
        className="w-full max-w-2xl bg-white h-full shadow-[0_8px_24px_rgba(15,15,15,0.12)] flex flex-col border-l border-[#dfe7e0]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#dfe7e0]">
          <div className="flex items-center gap-2">
            <History size={16} className="text-[#748079]" aria-hidden="true" />
            <h2 id="version-drawer-title" className="text-sm font-semibold text-[#263c35]">历史版本与里程碑快照</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭历史版本"
            className="p-1 hover:bg-[#e5eee7] rounded text-[#748079] hover:text-[#263c35] transition-colors duration-150"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        {/* Drawer Body: Two Column layout (Versions list & Preview) */}
        <div className="flex-1 flex overflow-hidden">
          {error && <p role="alert" className="absolute bottom-4 left-4 text-xs text-red-600 bg-red-50 p-2 rounded border border-[#dfe7e0] z-10">{error}</p>}
          {/* Left: Versions Timeline */}
          <div className="w-64 border-r border-[#dfe7e0] flex flex-col bg-[#f2f5f0]">
            {/* Create Snapshot Button */}
            <div className="p-3 border-b border-[#dfe7e0]">
              {isCreating ? (
                <form onSubmit={handleCreateSnapshot} className="space-y-2">
                  <input
                    type="text"
                    value={changeNote}
                    onChange={(e) => setChangeNote(e.target.value)}
                    placeholder="输入版本变更备注..."
                    className="w-full px-2 py-1.5 text-xs bg-white border border-[#dfe7e0] rounded outline-none focus:border-[#287d67] text-[#263c35]"
                    autoFocus
                  />
                  <div className="flex items-center gap-1">
                    <button
                      type="submit"
                      disabled={busy}
                      className="flex-1 py-1 bg-[#287d67] text-white rounded text-[11px] font-medium hover:bg-[#1e6754] disabled:opacity-40 transition-colors duration-150"
                    >
                      确认创建
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCreating(false)}
                      className="px-2 py-1 bg-white border border-[#dfe7e0] text-[#748079] hover:bg-[#e5eee7] hover:text-[#263c35] rounded text-[11px] transition-colors duration-150"
                    >
                      取消
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsCreating(true)}
                  className="w-full py-1.5 px-3 bg-white border border-[#dfe7e0] hover:bg-[#e5eee7] rounded text-xs font-medium text-[#263c35] flex items-center justify-center gap-1.5 transition-colors duration-150"
                >
                  <Plus size={13} />
                  <span>打点里程碑快照</span>
                </button>
              )}
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {versions.length === 0 ? (
                <div className="text-xs text-[#9aa59d] py-8 text-center">暂无快照记录</div>
              ) : (
                versions.map((ver) => {
                  const isSelected = selectedVersion?.id === ver.id;
                  return (
                    <div
                      key={ver.id}
                      onClick={() => setSelectedVerId(ver.id)}
                      className={`p-2.5 rounded border text-xs cursor-pointer transition-colors duration-150 ${
                        isSelected
                          ? 'bg-[#e5eee7] border-[#d3d1cb]'
                          : 'bg-white border-[#dfe7e0] hover:bg-[#e5eee7]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold text-[#263c35]">
                        <span className="flex items-center gap-1 text-[#263c35]">
                          <span className="px-1.5 py-0.2 bg-[#e5eee7] rounded text-[10px] font-bold">
                            V{ver.versionNum}
                          </span>
                        </span>
                        <span className="text-[10px] text-[#9aa59d] font-normal">
                          {new Date(ver.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#748079] mt-1 line-clamp-1">
                        {ver.changeNote || '手动快照'}
                      </div>
                      <div className="flex items-center gap-1 text-[10px] text-[#9aa59d] mt-1">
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
                    disabled={busy}
                    className="flex items-center gap-1 px-3 py-1.5 bg-purple-600 text-white rounded-md text-xs font-medium hover:bg-purple-700 transition-colors shadow-xs"
                    title="恢复此版本内容并单调递增生成新版本"
                  >
                    <RotateCcw size={13} />
                    <span>恢复至此版本</span>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6 font-mono text-xs text-gray-700 whitespace-pre-wrap bg-gray-50/20">
                  <FormulaText text={detail?.id === selectedVersion.id ? (detail.contentMd || '该快照为空') : '正在加载版本内容…'} />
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
