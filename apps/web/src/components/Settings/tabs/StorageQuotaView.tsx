import React, { useState, useEffect, useCallback } from 'react';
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
  Film,
  Music,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  Database,
} from 'lucide-react';
import { AttachmentDto, WorkspaceStorageStatsDto } from '@syncnote/shared';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { apiClient } from '../../../services/apiClient';
import { ConfirmDialog } from '../../ui';

interface StorageQuotaViewProps {
  workspaceId?: string;
}

export const StorageQuotaView: React.FC<StorageQuotaViewProps> = ({ workspaceId }) => {
  const currentWsId = workspaceId || kbStore.getActiveWorkspace()?.id;

  const [stats, setStats] = useState<WorkspaceStorageStatsDto | null>(null);
  const [attachments, setAttachments] = useState<AttachmentDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteAtt, setConfirmDeleteAtt] = useState<AttachmentDto | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!currentWsId) return;
    if (!apiClient.getToken()) {
      setStats({
        totalBytes: 0,
        totalFiles: 0,
        quotaBytes: Number(kbStore.getActiveWorkspace()?.storageQuotaBytes || 1024 * 1024 * 1024),
        usedPercentage: 0,
        topFiles: [],
      });
      setAttachments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const [statsRes, listRes] = await Promise.all([
        kbStore.getStorageStats(currentWsId),
        kbStore.getWorkspaceAttachments(currentWsId, { search: searchQuery }),
      ]);
      setStats(statsRes);
      setAttachments(listRes);
    } catch (err: any) {
      console.error('Failed to load storage data:', err);
      setErrorMsg('拉取存储数据失败，请重试');
    } finally {
      setLoading(false);
    }
  }, [currentWsId, searchQuery]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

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
    if (mimeType.startsWith('image/')) return <ImageIcon size={15} className="text-emerald-500" />;
    if (mimeType.startsWith('video/')) return <Film size={15} className="text-purple-500" />;
    if (mimeType.startsWith('audio/')) return <Music size={15} className="text-amber-500" />;
    if (mimeType.includes('pdf')) return <FileText size={15} className="text-red-500" />;
    if (mimeType.includes('zip') || mimeType.includes('tar') || mimeType.includes('compressed')) {
      return <FileArchive size={15} className="text-orange-500" />;
    }
    if (mimeType.includes('json') || mimeType.includes('javascript') || mimeType.includes('typescript')) {
      return <FileCode size={15} className="text-sky-500" />;
    }
    return <File size={15} className="text-gray-400" />;
  };

  // Download attachment
  const handleDownload = async (att: AttachmentDto) => {
    try {
      const res = await apiClient.getAttachmentDownloadUrl(att.id);
      if (res?.downloadUrl) {
        window.open(res.downloadUrl, '_blank');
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
            存储用量与附件资产
          </h3>
          <p className="text-xs text-[var(--nt-muted)] mt-1">
            监控 MinIO 对象存储用量，管理团队空间内上传的文档图片、附件与二进制资产
          </p>
        </div>

        <button
          type="button"
          onClick={fetchData}
          disabled={loading}
          className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-[var(--nt-ink)] bg-[var(--nt-canvas)] border border-[var(--nt-line)] rounded-md hover:bg-[var(--nt-hover)] transition-colors self-start sm:self-auto"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin text-[var(--nt-accent)]' : ''} />
          <span>刷新数据</span>
        </button>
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

      {/* Quota Progress Card */}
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

      {/* Attachments Section */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs font-semibold text-[var(--nt-ink)]">
            空间附件清单 ({attachments.length})
          </div>

          {/* Search Bar */}
          <div className="relative w-full sm:w-64">
            <Search size={13} className="absolute left-2.5 top-2 text-[var(--nt-subtle)]" />
            <input
              type="text"
              placeholder="按文件名筛选附件..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="nt-input w-full pl-8 pr-3 py-1 text-xs"
            />
          </div>
        </div>

        {/* Attachments Table */}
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
                {loading && attachments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-[var(--nt-subtle)]">
                      <RefreshCw size={18} className="animate-spin mx-auto mb-2 text-[var(--nt-accent)]" />
                      正在扫描空间附件资产...
                    </td>
                  </tr>
                ) : attachments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-[var(--nt-subtle)]">
                      <AlertTriangle size={18} className="mx-auto mb-2 text-[var(--nt-subtle)]" />
                      当前工作空间暂无已挂载的附件
                    </td>
                  </tr>
                ) : (
                  attachments.map((att) => (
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
                      <td className="py-2 px-3.5 max-w-[160px] truncate text-[var(--nt-muted)]">
                        {att.docId ? (
                          <div className="flex items-center gap-1.5 truncate" title={`Doc: ${att.docTitle || att.docId}`}>
                            <FileText size={12} className="text-[var(--nt-subtle)] flex-shrink-0" />
                            <span className="truncate">{att.docTitle || att.docId.slice(0, 8) + '...'}</span>
                          </div>
                        ) : (
                          <span className="text-[var(--nt-subtle)] italic">空间孤立附件</span>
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
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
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
