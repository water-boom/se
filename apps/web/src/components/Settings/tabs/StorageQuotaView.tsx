import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  HardDrive,
  RefreshCw,
  Search,
  Download,
  Trash2,
  File,
  FileText,
  Image as ImageIcon,
  FileCode,
  FileArchive,
  FileSpreadsheet,
  Film,
  Music,
  CheckCircle2,
  AlertCircle,
  Database,
  ExternalLink,
  Upload,
  FolderOpen,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AttachmentCategory,
  AttachmentDto,
  AttachmentScope,
  UserRole,
  WorkspaceAttachmentQueryDto,
  WorkspaceStorageStatsDto,
} from '@syncnote/shared';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { apiClient } from '../../../services/apiClient';
import { Button, ConfirmDialog } from '../../ui';

export type { AttachmentCategory, AttachmentScope };

export function getAttachmentCategory(mimeType: string): Exclude<AttachmentCategory, 'all'> {
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.includes('excel') || mime.includes('spreadsheet') || mime.includes('csv')) {
    return 'spreadsheet';
  }
  if (
    mime.includes('zip') ||
    mime.includes('tar') ||
    mime.includes('compressed') ||
    mime.includes('rar') ||
    mime.includes('7z') ||
    mime.includes('gzip')
  ) {
    return 'archive';
  }
  if (
    mime.includes('pdf') ||
    mime.includes('word') ||
    mime.includes('document') ||
    mime.includes('presentation') ||
    mime.includes('powerpoint') ||
    mime.startsWith('text/') ||
    mime.includes('markdown')
  ) {
    return 'document';
  }
  return 'other';
}

const FILE_FILTER_OPTIONS: Array<{ value: AttachmentCategory; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'document', label: '文档与PDF' },
  { value: 'image', label: '图片' },
  { value: 'spreadsheet', label: '表格' },
  { value: 'archive', label: '压缩包' },
  { value: 'other', label: '其他' },
];

const SCOPE_FILTER_OPTIONS: Array<{ value: AttachmentScope; label: string }> = [
  { value: 'all', label: '全部归属' },
  { value: 'shared', label: '空间共享资料' },
  { value: 'document', label: '文档附件' },
];

const PAGE_SIZE = 30;

function isKbStoreOnline(): boolean {
  const storeAny = kbStore as unknown as { isOnline?: () => boolean };
  if (typeof storeAny.isOnline === 'function') {
    return storeAny.isOnline();
  }
  return Boolean(
    apiClient.getToken() &&
      !kbStore.getIsDemoMode() &&
      (typeof navigator === 'undefined' || navigator.onLine !== false),
  );
}

export interface StorageQuotaViewProps {
  workspaceId?: string;
  canViewStats?: boolean;
  canEditFiles?: boolean;
  onSelectDoc?: (docId: string) => void;
}

export const StorageQuotaView: React.FC<StorageQuotaViewProps> = ({
  workspaceId,
  canViewStats = true,
  canEditFiles,
  onSelectDoc,
}) => {
  const activeWs = kbStore.getActiveWorkspace();
  const currentWsId = workspaceId || activeWs?.id;
  const effectiveCanEditFiles =
    canEditFiles ?? (activeWs?.role ? activeWs.role !== UserRole.VIEWER : true);
  const isOnline = isKbStoreOnline();

  const [stats, setStats] = useState<WorkspaceStorageStatsDto | null>(() =>
    canViewStats && !isOnline
      ? {
          totalBytes: 0,
          totalFiles: 0,
          quotaBytes: Number(
            activeWs?.storageQuotaBytes || 1024 * 1024 * 1024,
          ),
          usedPercentage: 0,
          topFiles: [],
        }
      : null,
  );
  const [attachments, setAttachments] = useState<AttachmentDto[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<AttachmentCategory>('all');
  const [scopeFilter, setScopeFilter] = useState<AttachmentScope>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteAtt, setConfirmDeleteAtt] = useState<AttachmentDto | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fetchSeqRef = useRef(0);

  const buildQuery = useCallback(
    (offset = 0): WorkspaceAttachmentQueryDto => ({
      ...(searchQuery.trim() ? { search: searchQuery.trim() } : {}),
      ...(typeFilter !== 'all' ? { category: typeFilter } : {}),
      ...(scopeFilter !== 'all' ? { scope: scopeFilter } : {}),
      limit: PAGE_SIZE,
      offset,
    }),
    [searchQuery, typeFilter, scopeFilter],
  );

  const fetchData = useCallback(async () => {
    if (!currentWsId) return;
    const seq = ++fetchSeqRef.current;
    if (!isKbStoreOnline()) {
      setStats(
        canViewStats
          ? {
              totalBytes: 0,
              totalFiles: 0,
              quotaBytes: Number(kbStore.getActiveWorkspace()?.storageQuotaBytes || 1024 * 1024 * 1024),
              usedPercentage: 0,
              topFiles: [],
            }
          : null,
      );
      setAttachments([]);
      setHasMore(false);
      setErrorMsg(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    const query = buildQuery(0);
    try {
      if (!canViewStats) {
        const listRes = await kbStore.getWorkspaceAttachments(currentWsId, query);
        if (seq !== fetchSeqRef.current) return;
        setStats(null);
        setAttachments(listRes);
        setHasMore(listRes.length === PAGE_SIZE);
      } else {
        const [statsRes, listRes] = await Promise.allSettled([
          kbStore.getStorageStats(currentWsId),
          kbStore.getWorkspaceAttachments(currentWsId, query),
        ]);
        if (seq !== fetchSeqRef.current) return;
        if (statsRes.status === 'fulfilled') {
          setStats(statsRes.value);
        } else {
          setStats(null);
        }
        if (listRes.status === 'fulfilled') {
          setAttachments(listRes.value);
          setHasMore(listRes.value.length === PAGE_SIZE);
        } else {
          setErrorMsg('拉取空间文件清单失败，请重试');
        }
      }
    } catch (err: any) {
      if (seq !== fetchSeqRef.current) return;
      console.error('Failed to load storage data:', err);
      setErrorMsg('拉取存储数据失败，请重试');
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [currentWsId, buildQuery, canViewStats]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleLoadMore = async () => {
    if (!currentWsId || loadingMore || !hasMore) return;
    const seq = fetchSeqRef.current;
    setLoadingMore(true);
    setErrorMsg(null);
    try {
      const more = await kbStore.getWorkspaceAttachments(
        currentWsId,
        buildQuery(attachments.length),
      );
      if (seq !== fetchSeqRef.current) return;
      setAttachments((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const next = [...prev];
        for (const item of more) {
          if (!seen.has(item.id)) next.push(item);
        }
        return next;
      });
      setHasMore(more.length === PAGE_SIZE);
    } catch (err: any) {
      if (seq !== fetchSeqRef.current) return;
      setErrorMsg(`加载更多文件失败: ${err?.message || '请重试'}`);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleUploadSharedFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentWsId || !effectiveCanEditFiles) return;
    setUploading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const uploaded = await apiClient.uploadAttachment(file, currentWsId, undefined);
      const msg = uploaded.isExisted
        ? `共享资料 "${uploaded.filename}" 已存在（秒传完成）`
        : `共享资料 "${uploaded.filename}" 上传成功`;
      setSuccessMsg(msg);
      toast.success(msg);
      await fetchData();
    } catch (err: any) {
      const msg = `上传共享资料失败: ${err?.message || '请稍后重试'}`;
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  // Format bytes to human readable string
  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const formatDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return dateStr;
    }
  };

  const getFileIcon = (mimeType: string) => {
    const lower = (mimeType || '').toLowerCase();
    if (lower.startsWith('image/')) return <ImageIcon size={15} className="text-emerald-500" />;
    if (lower.startsWith('video/')) return <Film size={15} className="text-purple-500" />;
    if (lower.startsWith('audio/')) return <Music size={15} className="text-amber-500" />;
    if (lower.includes('excel') || lower.includes('spreadsheet') || lower.includes('csv')) {
      return <FileSpreadsheet size={15} className="text-emerald-600" />;
    }
    if (lower.includes('pdf')) return <FileText size={15} className="text-red-500" />;
    if (lower.includes('zip') || lower.includes('tar') || lower.includes('compressed')) {
      return <FileArchive size={15} className="text-orange-500" />;
    }
    if (lower.includes('json') || lower.includes('javascript') || lower.includes('typescript')) {
      return <FileCode size={15} className="text-sky-500" />;
    }
    return <File size={15} className="text-gray-400" />;
  };

  // Download attachment
  const handleDownload = async (att: AttachmentDto) => {
    try {
      const res = await apiClient.getAttachmentDownloadUrl(att.id);
      if (res?.downloadUrl) {
        window.open(res.downloadUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err: any) {
      setErrorMsg(`下载附件失败: ${err.message || '网络异常'}`);
    }
  };

  // Delete attachment
  const handleDelete = (att: AttachmentDto) => {
    setConfirmDeleteAtt(att);
  };

  const executeDeleteAttachment = async (att: AttachmentDto) => {
    setDeletingId(att.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await kbStore.deleteAttachment(att.id);
      setSuccessMsg(`附件 "${att.filename}" 已成功删除并释放存储`);
      fetchData();
    } catch (err: any) {
      setErrorMsg(`删除失败: ${err.message || '无权删除此附件'}`);
    } finally {
      setDeletingId(null);
    }
  };

  const usedBytes = stats?.totalBytes || 0;
  const quotaBytes = stats?.quotaBytes || 1024 * 1024 * 1024;
  const usedPercentage = Math.min(100, stats?.usedPercentage || (quotaBytes > 0 ? (usedBytes / quotaBytes) * 100 : 0));

  // Determine progress bar color based on usage
  const getProgressColor = () => {
    if (usedPercentage >= 90) return 'bg-rose-600';
    if (usedPercentage >= 75) return 'bg-amber-600';
    return 'bg-[var(--nt-accent)]';
  };

  // Demo mode is a fully local offline experience: avoid fake zero stats and dead upload controls.
  if (kbStore.getIsDemoMode()) {
    return (
      <div className="min-w-0 space-y-5">
        <div className="rounded-xl border border-dashed border-line bg-surface px-5 py-10 text-center">
          <HardDrive size={24} strokeWidth={1.5} className="mx-auto mb-2.5 text-ink-subtle" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-ink">本地离线体验模式</h3>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
            当前为本地离线体验模式，空间存储与共享资料需启动后端服务后查看
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold tracking-tight text-ink flex items-center gap-2">
            <HardDrive size={17} className="text-[var(--nt-accent)]" />
            {canViewStats ? '存储用量与附件资产' : '团队空间文件资料库'}
          </h3>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
            {canViewStats
              ? '查看容量，管理空间共享资料和文档附件。'
              : '浏览和下载空间共享资料及有权访问的文档附件。'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {effectiveCanEditFiles && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                aria-label="选择空间共享资料文件"
                onChange={handleUploadSharedFile}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || !currentWsId}
                className="nt-focus flex min-h-8 items-center gap-1.5 rounded-md bg-accent-btn px-3 text-xs font-medium text-white hover:bg-accent-btn-hover disabled:opacity-50"
              >
                <Upload size={13} className={uploading ? 'animate-pulse' : ''} />
                <span>{uploading ? '正在上传...' : '上传空间共享资料'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={fetchData}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-[var(--nt-ink)] bg-[var(--nt-canvas)] border border-[var(--nt-line)] rounded-md hover:bg-[var(--nt-hover)] transition-colors"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin text-[var(--nt-accent)]' : ''} />
            <span>刷新</span>
          </button>
        </div>
      </div>

      {/* Alerts */}
      {errorMsg && (
        <div role="alert" className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-lg text-xs text-rose-600 dark:text-rose-400 flex items-center gap-2">
          <AlertCircle size={14} className="flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div role="status" className="flex items-center gap-2 border-l-2 border-status-ready px-3 py-1 text-[13px] text-status-ready">
          <CheckCircle2 size={14} className="flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {canViewStats && stats && (
        <section aria-label="存储配额" className="space-y-3 border-y border-line py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <h4 className="flex items-center gap-2 font-medium text-ink">
              <Database size={15} className="text-accent" aria-hidden="true" />
              MinIO 对象存储配额进度
            </h4>
            <p className="font-mono-tabular text-xs text-ink-muted">
              <strong className="text-ink">{formatBytes(usedBytes)}</strong> / {formatBytes(quotaBytes)}
            </p>
          </div>
          <div role="progressbar" aria-label="已用存储配额" aria-valuenow={Math.round(usedPercentage)}
            className="h-1.5 w-full overflow-hidden rounded-md bg-subtle">
            <div className={'h-full rounded-md ' + getProgressColor()} style={{ width: usedPercentage + '%' }} />
          </div>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
            <span>{stats.totalFiles ?? attachments.length} 个文件</span>
            <span>剩余 {formatBytes(Math.max(0, quotaBytes - usedBytes))}</span>
          </p>
        </section>
      )}

      {/* Attachments Section */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-xs font-semibold text-[var(--nt-ink)]">
              空间文件清单 ({attachments.length}
              {hasMore ? '+' : ''})
            </div>

            {/* Search Bar */}
            <div className="relative w-full sm:w-64">
              <label htmlFor="workspace-attachments-search" className="sr-only">
                按文件名筛选附件
              </label>
              <Search
                size={13}
                className="pointer-events-none absolute left-2.5 top-2 text-[var(--nt-subtle)]"
                aria-hidden="true"
              />
              <input
                id="workspace-attachments-search"
                type="search"
                autoCorrect="off"
                spellCheck={false}
                placeholder="按文件名筛选附件..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="nt-input w-full pl-8 pr-3 py-1 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Scope Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="按归属范围筛选">
              {SCOPE_FILTER_OPTIONS.map((opt) => {
                const active = scopeFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setScopeFilter(opt.value)}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[var(--nt-accent)] bg-[var(--nt-accent)]/10 text-[var(--nt-accent)]'
                        : 'border-[var(--nt-line)] bg-[var(--nt-surface)] text-[var(--nt-muted)] hover:text-[var(--nt-ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Type Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="按文件类型筛选">
              {FILE_FILTER_OPTIONS.map((opt) => {
                const active = typeFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTypeFilter(opt.value)}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[var(--nt-accent)] bg-[var(--nt-accent)]/10 text-[var(--nt-accent)]'
                        : 'border-[var(--nt-line)] bg-[var(--nt-surface)] text-[var(--nt-muted)] hover:text-[var(--nt-ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Attachments Table or Clean Empty State */}
        {loading && attachments.length === 0 ? (
          <div className="bg-[var(--nt-canvas)] border border-[var(--nt-line)] rounded-xl py-12 px-6 text-center text-xs text-[var(--nt-subtle)]">
            <RefreshCw size={20} className="animate-spin mx-auto mb-2.5 text-[var(--nt-accent)]" />
            <p>正在加载文件…</p>
          </div>
        ) : attachments.length === 0 ? (
          <div className="border-y border-line py-9 px-4 text-center text-[13px] text-ink-muted">
            {!isOnline ? (
              <>
                <HardDrive size={24} strokeWidth={1.5} className="mx-auto mb-2.5 text-[var(--nt-subtle)]" />
                <p className="font-medium text-[var(--nt-ink)]">本地离线体验模式</p>
                <p className="mt-1 text-[var(--nt-subtle)]">
                  当前为本地离线体验模式，启动后端服务后即可查看真实空间存储与共享资料清单
                </p>
              </>
            ) : (
              <>
                <FolderOpen size={24} strokeWidth={1.5} className="mx-auto mb-2.5 text-[var(--nt-subtle)]" />
                <p>
                  {typeFilter !== 'all' || scopeFilter !== 'all' || searchQuery.trim()
                    ? '当前筛选条件下暂无匹配文件'
                    : '当前工作空间暂无共享资料或文档附件'}
                </p>
              </>
            )}
          </div>
        ) : (
          <ul aria-label="文件列表" className="divide-y divide-line border-y border-line">
            {attachments.map((att) => (
              <li key={att.id} className="flex min-w-0 items-start gap-2 py-2.5 sm:gap-3">
                <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-subtle">
                  {getFileIcon(att.mimeType)}
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="truncate text-[13px] font-medium text-ink" title={att.filename}>{att.filename}</p>
                  {att.docId ? (
                    onSelectDoc ? (
                      <button type="button" onClick={() => onSelectDoc(att.docId!)}
                        className="nt-focus flex max-w-full items-center gap-1 rounded-sm text-left text-xs text-accent hover:underline">
                        <ExternalLink size={12} className="shrink-0" aria-hidden="true" />
                        <span className="truncate" title={att.docTitle || undefined}>{att.docTitle || '所在文档'}</span>
                      </button>
                    ) : <p className="truncate text-xs text-ink-muted">{att.docTitle || '文档附件'}</p>
                  ) : <p className="text-xs text-ink-muted">空间共享资料</p>}
                  <p className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-ink-muted">
                    <span>{formatBytes(att.fileSize)}</span>
                    <span className="min-w-0 break-all">{att.uploaderName || '团队成员'}</span>
                    <time dateTime={att.createdAt}>{formatDate(att.createdAt)}</time>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button variant="ghost" size="icon" onClick={() => void handleDownload(att)}
                    aria-label={'下载 ' + att.filename} title="下载附件">
                    <Download size={15} aria-hidden="true" />
                  </Button>
                  {effectiveCanEditFiles && (
                    <Button variant="ghost" size="icon" onClick={() => handleDelete(att)}
                      disabled={deletingId === att.id} className="text-rose-700 dark:text-rose-300"
                      aria-label={'删除 ' + att.filename} title="删除附件">
                      <Trash2 size={15} aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {hasMore && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={loadingMore}
              className="px-4 py-1.5 text-xs font-medium text-[var(--nt-ink)] bg-[var(--nt-canvas)] border border-[var(--nt-line)] rounded-md hover:bg-[var(--nt-hover)] transition-colors disabled:opacity-50"
            >
              {loadingMore ? '正在加载更多...' : '加载更多'}
            </button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmDeleteAtt)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteAtt(null);
        }}
        title="彻底删除附件"
        description={`确定要删除附件 "${confirmDeleteAtt?.filename || ''}" 吗？删除后将释放存储空间，若文档中引用了此文件将无法再访问。`}
        confirmText="确认删除"
        onConfirm={async () => {
          if (confirmDeleteAtt) await executeDeleteAttachment(confirmDeleteAtt);
        }}
      />
    </div>
  );
};
