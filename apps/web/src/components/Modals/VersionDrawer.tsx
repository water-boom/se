import React, { useState, useEffect } from 'react';
import { X, History, RotateCcw, Plus, User, GitCompare } from 'lucide-react';
import { DocumentVersionDetail, VersionDiffResult } from '@syncnote/shared';
import { kbStore } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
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
  const [showDiff, setShowDiff] = useState(false);
  const [diffResult, setDiffResult] = useState<VersionDiffResult | null>(null);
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
    setDiffResult(null);
    kbStore.loadVersionDetail(docId, selectedVerId).then((result) => {
      if (active) setDetail(result);
    }).catch((err) => {
      if (active) setError(`读取版本内容失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    });
    return () => { active = false; };
  }, [isOpen, docId, selectedVerId]);

  useEffect(() => {
    if (!isOpen || !showDiff || !selectedVerId) {
      setDiffResult(null);
      return;
    }
    const target = versionList.find((v) => v.id === selectedVerId);
    if (!target || target.versionNum <= 1) {
      setDiffResult(null);
      return;
    }
    let active = true;
    apiClient
      .diffVersions(docId, target.versionNum - 1, target.versionNum)
      .then((res) => {
        if (active) setDiffResult(res);
      })
      .catch(() => {
        if (active) setDiffResult(null);
      });
    return () => {
      active = false;
    };
  }, [isOpen, showDiff, selectedVerId, docId, versionList]);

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
      className="fixed inset-0 z-50 overflow-hidden bg-black/40 backdrop-blur-sm flex justify-end animate-in fade-in duration-150 overscroll-contain"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="version-drawer-title"
        className="w-full max-w-2xl bg-[var(--nt-canvas)] text-[var(--nt-ink)] h-full shadow-[var(--nt-shadow)] flex flex-col border-l border-[var(--nt-line)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--nt-line)] bg-[var(--nt-surface)]">
          <div className="flex items-center gap-2">
            <History size={16} className="text-[var(--nt-accent)]" aria-hidden="true" />
            <h2 id="version-drawer-title" className="text-sm font-semibold text-[var(--nt-ink)]">历史版本与里程碑快照</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭历史版本"
            className="nt-icon-btn p-1"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        {/* Drawer Body: Two Column layout (Versions list & Preview) */}
        <div className="flex-1 flex overflow-hidden">
          {error && <p role="alert" className="absolute bottom-4 left-4 text-xs text-rose-500 bg-rose-500/10 p-2.5 rounded-lg border border-rose-500/30 z-10">{error}</p>}
          {/* Left: Versions Timeline */}
          <div className="w-64 border-r border-[var(--nt-line)] flex flex-col bg-[var(--nt-sidebar)]">
            {/* Create Snapshot Button */}
            <div className="p-3 border-b border-[var(--nt-line)]">
              {isCreating ? (
                <form onSubmit={handleCreateSnapshot} className="space-y-2">
                  <input
                    type="text"
                    value={changeNote}
                    onChange={(e) => setChangeNote(e.target.value)}
                    placeholder="输入版本变更备注..."
                    className="nt-input w-full px-2.5 py-1.5 text-xs"
                    autoFocus
                  />
                  <div className="flex items-center gap-1.5">
                    <button
                      type="submit"
                      disabled={busy}
                      className="flex-1 py-1.5 bg-[var(--nt-accent-btn)] hover:bg-[var(--nt-accent-btn-hover)] text-white rounded-md text-[11px] font-semibold disabled:opacity-40 transition-colors duration-150 shadow-sm"
                    >
                      确认创建
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCreating(false)}
                      className="px-2.5 py-1.5 bg-[var(--nt-canvas)] border border-[var(--nt-line)] text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)] rounded-md text-[11px] font-medium transition-colors duration-150"
                    >
                      取消
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsCreating(true)}
                  className="w-full py-1.5 px-3 bg-[var(--nt-canvas)] border border-[var(--nt-line)] hover:bg-[var(--nt-hover)] rounded-lg text-xs font-semibold text-[var(--nt-accent)] flex items-center justify-center gap-1.5 transition-colors duration-150"
                >
                  <Plus size={13} />
                  <span>打点里程碑快照</span>
                </button>
              )}
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {versions.length === 0 ? (
                <div className="text-xs text-[var(--nt-subtle)] py-8 text-center">暂无快照记录</div>
              ) : (
                versions.map((ver) => {
                  const isSelected = selectedVersion?.id === ver.id;
                  return (
                    <div
                      key={ver.id}
                      onClick={() => setSelectedVerId(ver.id)}
                      className={`p-2.5 rounded-lg border text-xs cursor-pointer transition-colors duration-150 ${
                        isSelected
                          ? 'bg-[var(--nt-accent-soft)] border-[var(--nt-accent)]/40'
                          : 'bg-[var(--nt-canvas)] border-[var(--nt-line)] hover:bg-[var(--nt-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold text-[var(--nt-ink)]">
                        <span className="flex items-center gap-1 text-[var(--nt-accent)]">
                          <span className="px-1.5 py-0.5 bg-[var(--nt-surface)] rounded text-[10px] font-bold border border-[var(--nt-line)]">
                            V{ver.versionNum}
                          </span>
                        </span>
                        <span className="text-[10px] text-[var(--nt-subtle)] font-normal">
                          {new Date(ver.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--nt-muted)] mt-1 line-clamp-1">
                        {ver.changeNote || '手动快照'}
                      </div>
                      <div className="flex items-center gap-1 text-[11px] text-[var(--nt-subtle)] mt-1">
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
          <div className="flex-1 flex flex-col bg-[var(--nt-canvas)] overflow-hidden">
            {selectedVersion ? (
              <>
                <div className="px-6 py-3 border-b border-[var(--nt-line)] flex items-center justify-between bg-[var(--nt-surface)]">
                  <div>
                    <div className="text-sm font-semibold text-[var(--nt-ink)] flex items-center gap-2">
                      <span>V{selectedVersion.versionNum} 快照预览</span>
                      <span className="text-xs text-[var(--nt-muted)] font-normal">
                        ({new Date(selectedVersion.createdAt).toLocaleString()})
                      </span>
                    </div>
                    <div className="text-xs text-[var(--nt-muted)] mt-0.5">
                      操作者: {selectedVersion.authorName} · 变更说明: {selectedVersion.changeNote || '无'}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {selectedVersion.versionNum > 1 && (
                      <button
                        type="button"
                        onClick={() => setShowDiff((prev) => !prev)}
                        className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          showDiff
                            ? 'bg-[var(--nt-accent-soft)] border-[var(--nt-accent)] text-[var(--nt-accent)]'
                            : 'bg-[var(--nt-canvas)] border-[var(--nt-line)] text-[var(--nt-ink)] hover:bg-[var(--nt-hover)]'
                        }`}
                        title="与上一版本进行 Myers Diff 差异对比"
                      >
                        <GitCompare size={13} />
                        <span>{showDiff ? '返回全文' : '对比 V' + (selectedVersion.versionNum - 1)}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleRestore(selectedVersion)}
                      disabled={busy}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--nt-accent-btn)] hover:bg-[var(--nt-accent-btn-hover)] text-white rounded-lg text-xs font-semibold transition-colors shadow-sm"
                      title="恢复此版本内容并单调递增生成新版本"
                    >
                      <RotateCcw size={13} />
                      <span>恢复至此版本</span>
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-6 font-mono text-xs text-[var(--nt-ink)] whitespace-pre-wrap bg-[var(--nt-canvas)] leading-relaxed">
                  {showDiff && diffResult ? (
                    <div className="space-y-1">
                      <div className="text-[11px] font-sans text-[var(--nt-muted)] mb-3">
                        正在对比 V{diffResult.baseVersion} → V{diffResult.targetVersion}
                      </div>
                      {diffResult.diffChunks.map((chunk, idx) => (
                        <div
                          key={idx}
                          className={`px-2 py-0.5 rounded ${
                            chunk.type === 'add'
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : chunk.type === 'delete'
                                ? 'bg-rose-500/15 text-rose-500 line-through'
                                : 'text-[var(--nt-ink)]'
                          }`}
                        >
                          {chunk.type === 'add' ? '+ ' : chunk.type === 'delete' ? '- ' : '  '}
                          {chunk.value}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <FormulaText text={detail?.id === selectedVersion.id ? (detail.contentMd || '该快照为空') : '正在加载版本内容…'} />
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-[var(--nt-subtle)]">
                请从左侧选择版本快照进行查阅
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
