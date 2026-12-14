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
import { ConfirmDialog } from '../../ui';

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

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-[var(--nt-line)]">
        <div>
          <h3 className="text-base font-semibold text-[var(--nt-ink)] flex items-center gap-2">
            <HardDrive size={17} className="text-[var(--nt-accent)]" />
            {canViewStats ? '存储用量与附件资产' : '团队空间文件资料库'}
          </h3>
          <p className="text-xs text-[var(--nt-muted)] mt-1">
            {canViewStats
              ? '监控对象存储用量，上传空间共享资料，或按归属与类型检索、下载与管理团队附件'
              : '集中浏览、检索与下载空间共享资料及可访问文档中的图片、PDF 与表格附件'}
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
                className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-[var(--nt-accent)] rounded-md hover:opacity-90 transition-opacity disabled:opacity-50"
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
            <span>刷新数据</span>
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
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-xs text-emerald-500 flex items-center gap-2">
          <CheckCircle2 size={14} className="flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Quota Progress Card (Admin/Owner only) */}
      {canViewStats && stats && (
        <div className="p-4 bg-[var(--nt-canvas)] border border-[var(--nt-line)] rounded-xl space-y-4">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-[var(--nt-ink)] font-medium">
              <Database size={14} className="text-[var(--nt-accent)]" />
              <span>MinIO 对象存储配额进度</span>
            </div>
            <div className="font-mono text-[var(--nt-muted)] text-xs">
              <span className="font-semibold text-[var(--nt-ink)]">{formatBytes(usedBytes)}</span> / {formatBytes(quotaBytes)}
              <span className="ml-2 font-medium text-[var(--nt-accent)]">({usedPercentage.toFixed(1)}%)</span>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="w-full h-2 bg-[var(--nt-surface)] border border-[var(--nt-line)] rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${getProgressColor()}`}
              style={{ width: `${usedBytes > 0 ? Math.max(usedPercentage, 1) : 0}%` }}
            />
          </div>

          {/* 3 Metric Mini Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="p-3 bg-[var(--nt-surface)] border border-[var(--nt-line)] rounded-lg">
              <div className="text-[11px] text-[var(--nt-muted)] font-medium">已消耗存储</div>
              <div className="text-base font-bold text-[var(--nt-ink)] mt-0.5">{formatBytes(usedBytes)}</div>
            </div>
            <div className="p-3 bg-[var(--nt-surface)] border border-[var(--nt-line)] rounded-lg">
              <div className="text-[11px] text-[var(--nt-muted)] font-medium">累计附件总数</div>
              <div className="text-base font-bold text-[var(--nt-ink)] mt-0.5">{stats?.totalFiles ?? attachments.length} 个</div>
            </div>
            <div className="p-3 bg-[var(--nt-surface)] border border-[var(--nt-line)] rounded-lg">
              <div className="text-[11px] text-[var(--nt-muted)] font-medium">剩余可用容量</div>
              <div className="text-base font-bold text-[var(--nt-ink)] mt-0.5">
                {formatBytes(Math.max(0, quotaBytes - usedBytes))}
              </div>
            </div>
          </div>
        </div>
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
            <p>正在扫描空间附件资产...</p>
          </div>
        ) : attachments.length === 0 ? (
          <div className="bg-[var(--nt-canvas)] border border-[var(--nt-line)] rounded-xl py-12 px-6 text-center text-xs text-[var(--nt-muted)]">
            {!isOnline ? (
              <>
                <HardDrive size={24} strokeWidth={1.5} className="mx-auto mb-2.5 text-[var(--nt-subtle)]" />
                <p className="font-medium text-[var(--nt-ink)]">本地离线体验模式</p>
                <p className="mt-1 text-[var(--nt-subtle)]">
                  当前为本地离线体验模式，启动后端服务后即可查看真实空间存储与操作审计流水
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
          <div className="bg-[var(--nt-canvas)] border border-[var(--nt-line)] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="bg-[var(--nt-surface)] border-b border-[var(--nt-line)] text-[var(--nt-muted)] font-medium select-none">
                  <tr className="whitespace-nowrap">
                    <th className="py-2.5 px-3.5 whitespace-nowrap">文件名</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">挂载页面</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">文件大小</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">上传者</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">上传时间</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--nt-line)] text-[var(--nt-ink)]">
                  {attachments.map((att) => (
                    <tr key={att.id} className="hover:bg-[var(--nt-hover)] transition-colors">
                      {/* Filename & Icon */}
                      <td className="py-2 px-3.5 font-medium text-[var(--nt-ink)] max-w-[220px]">
                        <div className="flex items-center gap-2 truncate">
                          <span className="flex-shrink-0">{getFileIcon(att.mimeType)}</span>
                          <span className="truncate" title={att.filename}>
                            {att.filename}
                          </span>
                        </div>
                      </td>

                      {/* Associated Document */}
                      <td className="py-2 px-3.5 max-w-[180px] truncate text-[var(--nt-muted)]">
                        {att.docId ? (
                          onSelectDoc ? (
                            <button
                              type="button"
                              onClick={() => onSelectDoc(att.docId!)}
                              className="inline-flex max-w-full items-center gap-1 rounded px-1.5 py-0.5 text-left text-[var(--nt-accent)] transition-colors hover:bg-[var(--nt-surface)] hover:underline"
                              title={`打开所属文档：${att.docTitle || att.docId}`}
                            >
                              <FileText size={12} className="flex-shrink-0" />
                              <span className="truncate">{att.docTitle || att.docId.slice(0, 8) + '...'}</span>
                              <ExternalLink size={11} className="flex-shrink-0 opacity-70" />
                            </button>
                          ) : (
                            <div className="flex items-center gap-1.5 truncate" title={`Doc: ${att.docTitle || att.docId}`}>
                              <FileText size={12} className="text-[var(--nt-subtle)] flex-shrink-0" />
                              <span className="truncate">{att.docTitle || att.docId.slice(0, 8) + '...'}</span>
                            </div>
                          )
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--nt-accent)]/30 bg-[var(--nt-accent)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--nt-accent)]">
                            <FolderOpen size={11} className="flex-shrink-0" aria-hidden="true" />
                            <span>空间共享资料</span>
                          </span>
                        )}
                      </td>

                      {/* File Size */}
                      <td className="py-2 px-3.5 font-mono text-[11px] text-[var(--nt-muted)] whitespace-nowrap">
                        {formatBytes(att.fileSize)}
                      </td>

                      {/* Uploader */}
                      <td className="py-2 px-3.5 text-[var(--nt-muted)] whitespace-nowrap">
                        {att.uploaderName || '团队成员'}
                      </td>

                      {/* Upload Time */}
                      <td className="py-2 px-3.5 font-mono text-[11px] text-[var(--nt-subtle)] whitespace-nowrap">
                        {formatDate(att.createdAt)}
                      </td>

                      {/* Actions */}
                      <td className="py-2 px-3.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleDownload(att)}
                            className="nt-icon-btn p-1"
                            aria-label={`下载 ${att.filename}`}
                            title="下载附件"
                          >
                            <Download size={13} />
                          </button>
                          {effectiveCanEditFiles && (
                            <button
                              type="button"
                              onClick={() => handleDelete(att)}
                              disabled={deletingId === att.id}
                              className="p-1 text-[var(--nt-subtle)] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/15 rounded transition-colors disabled:opacity-40"
                              aria-label={`删除 ${att.filename}`}
                              title="彻底删除以释放空间"
                            >
                              <Trash2 size={13} className={deletingId === att.id ? 'animate-spin' : ''} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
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
