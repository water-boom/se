import React, { useState, useEffect } from 'react';
import { X, History, RotateCcw, Plus, User, GitCompare } from 'lucide-react';
import { DocumentVersionDetail, VersionDiffResult } from '@syncnote/shared';
import { kbStore } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { FormulaText } from '../Editor/FormulaText';
import 'katex/dist/katex.min.css';
import { Dialog, SheetContent, DialogTitle, Button, Input, Badge, ScrollArea, ConfirmDialog, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui';
import { cn } from '../../lib/utils';

export interface VersionDrawerProps {
  isOpen: boolean;
  docId: string;
  docTitle: string;
  isLocked?: boolean;
  initialVersionId?: string | null;
  initialShowDiff?: boolean;
  initialCreate?: boolean;
  onClose: () => void;
  onVersionRestored?: () => void;
}

export const VersionDrawer: React.FC<VersionDrawerProps> = ({
  isOpen,
  docId,
  isLocked = false,
  initialVersionId,
  initialShowDiff = false,
  initialCreate = false,
  onClose,
  onVersionRestored,
}) => {
  const [selectedVerId, setSelectedVerId] = useState<string | null>(null);
  const [changeNote, setChangeNote] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [versionList, setVersionList] = useState<DocumentVersionDetail[]>(() =>
    kbStore.getVersions(docId),
  );
  const [detail, setDetail] = useState<DocumentVersionDetail | null>(null);
  const [comparison, setComparison] = useState<string>('');
  const [showDiff, setShowDiff] = useState(false);
  const [diffResult, setDiffResult] = useState<VersionDiffResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmRestoreVer, setConfirmRestoreVer] = useState<DocumentVersionDetail | null>(null);
  const canDiff = kbStore.isOnline();

  useEffect(() => {
    if (isOpen && docId) {
      let active = true;
      const localList = kbStore.getVersions(docId);
      setVersionList(localList);
      setSelectedVerId(
        initialVersionId && localList.some((v) => v.id === initialVersionId)
          ? initialVersionId
          : localList[0]?.id || null,
      );
      setComparison('');
      setShowDiff(Boolean(initialShowDiff) && kbStore.isOnline());
      setIsCreating(Boolean(initialCreate));
      setChangeNote('');
      setDetail(null);
      setError('');
      if (kbStore.isOnline()) {
        setLoading(true);
        kbStore
          .loadVersions(docId)
          .then((v) => {
            if (active) {
              setVersionList([...v]);
              setSelectedVerId(
                initialVersionId && v.some((item) => item.id === initialVersionId)
                  ? initialVersionId
                  : v[0]?.id || null,
              );
            }
          })
          .catch((err) => {
            if (active) setError(`获取版本失败：${err instanceof Error ? err.message : '请稍后重试'}`);
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      }
      return () => {
        active = false;
      };
    }
  }, [isOpen, docId, initialVersionId, initialShowDiff, initialCreate]);

  useEffect(() => {
    if (!isOpen || !selectedVerId) return;
    let active = true;
    const localMatch = kbStore.getVersions(docId).find((v) => v.id === selectedVerId) || null;
    setDetail(localMatch);
    setDiffResult(null);
    kbStore
      .loadVersionDetail(docId, selectedVerId)
      .then((result) => {
        if (active) setDetail(result);
      })
      .catch((err) => {
        if (active && !localMatch) {
          setError(`读取版本内容失败：${err instanceof Error ? err.message : '请稍后重试'}`);
        }
      });
    return () => {
      active = false;
    };
  }, [isOpen, docId, selectedVerId]);

  useEffect(() => {
    if (!isOpen || !showDiff || !selectedVerId) {
      setDiffResult(null);
      return;
    }
    if (!kbStore.isOnline()) {
      setDiffResult(null);
      return;
    }
    const selected = versionList.find((version) => version.id === selectedVerId);
    if (!selected) return;
    const target = comparison || (selected.versionNum > 1 ? String(selected.versionNum - 1) : 'current');
    if (Number(target) === selected.versionNum) return;
    let active = true;
    setDiffResult(null);
    setError('');
    const baseVersion = target === 'current' ? selected.versionNum : Number(target);
    const targetVersion = target === 'current' ? 'current' : selected.versionNum;
    apiClient.diffVersions(docId, baseVersion, targetVersion)
      .then((result) => { if (active) setDiffResult(result); })
      .catch((error) => { if (active) setError(`对比版本失败：${error.message}`); });
    return () => { active = false; };
  }, [isOpen, showDiff, selectedVerId, docId, versionList, comparison]);

  const versions = versionList;
  const selectedVersion = versions.find((v) => v.id === selectedVerId) || versions[0];

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changeNote.trim() || busy || isLocked) return;
    setBusy(true);
    setError('');
    try {
      const v = await kbStore.createVersion(docId, changeNote.trim());
      setVersionList([...kbStore.getVersions(docId)]);
      setChangeNote('');
      setIsCreating(false);
      setSelectedVerId(v.id);
    } catch (err) {
      setError(`创建快照失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = (ver: DocumentVersionDetail) => {
    if (busy) return;
    setConfirmRestoreVer(ver);
  };

  const executeRestore = async (ver: DocumentVersionDetail) => {
    setBusy(true);
    setError('');
    try {
      await kbStore.restoreVersion(docId, ver.id);
      const wsId = kbStore.getActiveWorkspace()?.id;
      if (wsId && !kbStore.getIsDemoMode()) {
        await kbStore.refreshWorkspaceData(wsId, false);
      }
      onVersionRestored?.();
      onClose();
    } catch (err) {
      setError(`恢复版本失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <SheetContent widthClass="max-w-2xl" className="p-0">
        <div className="flex shrink-0 items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2">
            <History size={15} className="text-accent" aria-hidden="true" />
            <DialogTitle className="text-sm font-semibold text-ink">
              历史版本与里程碑快照
            </DialogTitle>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="关闭历史版本">
            <X size={15} />
          </Button>
        </div>

        {error && (
          <p
            role="alert"
            className="mx-6 mt-3 rounded-md border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-400"
          >
            {error}
          </p>
        )}

        {loading && versions.length === 0 ? (
          <div role="status" className="flex flex-1 items-center justify-center p-8 text-xs text-ink-muted">
            正在加载历史版本快照…
          </div>
        ) : versions.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-surface text-ink-subtle">
              <History size={20} />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-ink">暂无历史版本快照</p>
              <p className="max-w-xs text-xs leading-relaxed text-ink-muted">
                你可以随时为当前文稿打点一个里程碑快照，后续支持逐行 Diff 比对与前向无损恢复。
              </p>
            </div>
            {isCreating ? (
              <form onSubmit={handleCreateSnapshot} className="flex w-full max-w-sm gap-2">
                <Input
                  value={changeNote}
                  onChange={(e) => setChangeNote(e.target.value)}
                  placeholder="输入里程碑备注（如 v1.0 初稿定版）…"
                  autoFocus
                />
                <Button type="submit" variant="accent" disabled={busy || isLocked}>
                  {busy ? '正在保存…' : '保存'}
                </Button>
                <Button variant="ghost" onClick={() => setIsCreating(false)}>
                  取消
                </Button>
              </form>
            ) : (
              <Button variant="accent" disabled={isLocked} onClick={() => setIsCreating(true)}>
                <Plus size={13} />
                <span>打点首个里程碑快照</span>
              </Button>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col sm:flex-row overflow-y-auto">
            {/* Left Versions Timeline */}
            <div className="flex w-full sm:w-56 min-h-36 max-h-[min(224px,35dvh)] sm:max-h-none shrink-0 flex-col border-b sm:border-b-0 sm:border-r border-line bg-sidebar">
              <div className="border-b border-line p-3">
                {isCreating ? (
                  <form onSubmit={handleCreateSnapshot} className="space-y-2">
                    <Input
                      value={changeNote}
                      onChange={(e) => setChangeNote(e.target.value)}
                      placeholder="输入版本变更备注…"
                      autoFocus
                    />
                    <div className="flex items-center gap-1.5">
                      <Button type="submit" variant="accent" size="sm" className="flex-1" disabled={busy || isLocked}>
                        确认创建
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setIsCreating(false)}>
                        取消
                      </Button>
                    </div>
                  </form>
                ) : (
                  <Button
                    variant="outline"
                    className="w-full text-accent"
                    onClick={() => setIsCreating(true)}
                    disabled={isLocked}
                  >
                    <Plus size={13} />
                    <span>打点里程碑快照</span>
                  </Button>
                )}
              </div>

              <ScrollArea className="flex-1 min-h-0">
                <div className="space-y-1.5 p-2">
                  {versions.map((ver) => {
                    const isSelected = selectedVersion?.id === ver.id;
                    return (
                      <button
                        key={ver.id}
                        type="button"
                        onClick={() => { setComparison(''); setSelectedVerId(ver.id); }}
                        className={cn(
                          'w-full rounded-lg border p-2.5 text-left text-xs transition-colors',
                          isSelected
                            ? 'border-accent-border bg-accent-soft'
                            : 'border-line bg-surface hover:bg-hover',
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <Badge variant={isSelected ? 'accent' : 'neutral'} className="font-mono-tabular">
                            V{ver.versionNum}
                          </Badge>
                          <span className="font-mono-tabular text-[10px] text-ink-subtle">
                            {new Date(ver.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <div className="mt-1.5 line-clamp-1 text-[11.5px] font-medium text-ink">
                          {ver.changeNote || '手动里程碑快照'}
                        </div>
                        <div className="mt-1 flex items-center gap-1 text-[10.5px] text-ink-subtle">
                          <User size={10} />
                          <span>{ver.authorName}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </ScrollArea>
            </div>

            {/* Right Snapshot Preview */}
            <div key={selectedVersion?.id} className="min-h-40 min-w-0 flex-1 overflow-y-auto bg-canvas">
              {selectedVersion && (
                <>
                  <div className="flex flex-col gap-2 border-b border-line bg-surface px-3 py-3 sm:px-5">
                    <div className="min-w-0 pr-2">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                        <span>V{selectedVersion.versionNum} 快照</span>
                        <span className="font-mono-tabular text-[11px] font-normal text-ink-subtle">
                          {new Date(selectedVersion.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-ink-muted">
                        操作者：{selectedVersion.authorName} · {selectedVersion.changeNote || '无备注'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!canDiff && (
                        <span className="hidden text-[11px] text-ink-subtle lg:inline">
                          离线模式暂不支持版本对比
                        </span>
                      )}
                      {showDiff && canDiff && (
                        <Select
                          value={comparison || (selectedVersion.versionNum > 1 ? String(selectedVersion.versionNum - 1) : 'current')}
                          onValueChange={setComparison}
                        >
                          <SelectTrigger aria-label="对比目标" className="h-8 w-auto min-w-[108px] max-w-48 text-xs">
                            <SelectValue>
                              {(comparison || (selectedVersion.versionNum > 1 ? String(selectedVersion.versionNum - 1) : 'current')) === 'current'
                                ? '当前正文'
                                : `V${comparison || (selectedVersion.versionNum - 1)}`}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="current">当前正文</SelectItem>
                            {versions.filter((version) => version.id !== selectedVersion.id).map((version) => (
                              <SelectItem key={version.id} value={String(version.versionNum)}>
                                V{version.versionNum}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      {(
                        <Button
                          variant={showDiff ? 'accent' : 'outline'}
                          size="sm"
                          onClick={() => setShowDiff((prev) => !prev)}
                          disabled={!canDiff}
                          title={!canDiff ? '离线体验模式暂不支持版本逐行对比' : undefined}
                        >
                          <GitCompare size={12.5} />
                          <span>{showDiff ? '返回全文' : '版本对比'}</span>
                        </Button>
                      )}
                      <Button
                        variant="accent"
                        size="sm"
                        onClick={() => handleRestore(selectedVersion)}
                        disabled={busy || isLocked}
                      >
                        <RotateCcw size={12.5} />
                        <span>恢复至此版本</span>
                      </Button>
                    </div>
                  </div>

                  <div className="p-4 sm:p-6">
                    <div className="font-mono text-xs leading-relaxed text-ink whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {showDiff && !canDiff ? (
                        <p className="font-sans text-xs leading-relaxed text-ink-muted">
                          当前为本地离线体验模式，版本逐行对比需启动后端服务后使用；本地快照创建与恢复仍可使用。
                        </p>
                      ) : showDiff && !diffResult ? (
                        <p className="font-sans text-xs leading-relaxed text-ink-muted">
                          {error ? '差异对比加载失败，请重试。' : '正在计算差异…'}
                        </p>
                      ) : showDiff && diffResult ? (
                        <div className="space-y-1">
                          <div className="mb-3 font-sans text-[11px] text-ink-muted">
                            正在对比 V{diffResult.baseVersion} → {diffResult.targetVersion === 'current' ? '当前正文' : `V${diffResult.targetVersion}`}
                          </div>
                          {diffResult.diffChunks.map((chunk, idx) => (
                            <div
                              key={idx}
                              className={cn(
                                'rounded px-2 py-0.5',
                                chunk.type === 'add'
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : chunk.type === 'delete'
                                    ? 'bg-rose-500/15 text-rose-600 line-through dark:text-rose-400'
                                    : 'text-ink',
                              )}
                            >
                              {chunk.type === 'add' ? '+ ' : chunk.type === 'delete' ? '- ' : '  '}
                              {chunk.value}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <FormulaText
                          text={
                            detail?.id === selectedVersion.id
                              ? detail.contentMd || '该快照为空'
                              : '正在加载版本内容…'
                          }
                        />
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </SheetContent>

      <ConfirmDialog
        open={Boolean(confirmRestoreVer)}
        onOpenChange={(open) => {
          if (!open) setConfirmRestoreVer(null);
        }}
        title="恢复历史版本"
        description={
          confirmRestoreVer
            ? `恢复 V${confirmRestoreVer.versionNum} 会生成新版本，保留原有历史。若当前已保存内容与最新快照不同，将为它创建备份。未保存的编辑不在备份中，请先确认协作者都已保存。`
            : ''
        }
        confirmText="确认恢复"
        destructive={false}
        onConfirm={async () => {
          if (confirmRestoreVer && !isLocked) await executeRestore(confirmRestoreVer);
        }}
      />
    </Dialog>
  );
};
