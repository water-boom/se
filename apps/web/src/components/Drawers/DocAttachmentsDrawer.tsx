import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Paperclip,
  Download,
  Trash2,
  FileText,
  Upload,
  Image as ImageIcon,
  Loader2,
  Lock,
} from 'lucide-react';
import { AttachmentDto } from '@syncnote/shared';
import { apiClient } from '../../services/apiClient';
import { teamRequirement, useTeamAvailability } from '../../hooks/useTeamAvailability';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import { kbStore } from '../../services/knowledgeBaseStore';
import { Dialog, DialogClose, DialogDescription, DialogTitle, SheetContent } from '../ui/dialog';
import { Button, ConfirmDialog } from '../ui';

export interface DocAttachmentsDrawerProps {
  isOpen: boolean;
  docId: string;
  docTitle: string;
  canEdit: boolean;
  isLocked: boolean;
  listRevision: number;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface FailedAttachmentUpload {
  id: string;
  file: File;
  error: string;
}

export interface AttachmentUploadProgress {
  current: number;
  total: number;
  name: string;
}

export interface AttachmentBatchUploadResult {
  succeededCount: number;
  failures: FailedAttachmentUpload[];
}

export async function executeAttachmentUploadBatch(
  files: File[],
  uploadFn: (file: File) => Promise<unknown>,
  onProgress?: (progress: AttachmentUploadProgress) => void,
  formatError: (err: unknown, fallback: string) => string = formatApiErrorMessage,
): Promise<AttachmentBatchUploadResult> {
  let succeededCount = 0;
  const failures: FailedAttachmentUpload[] = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i]!;
    onProgress?.({ current: i + 1, total: files.length, name: file.name });
    try {
      await uploadFn(file);
      succeededCount++;
    } catch (err) {
      failures.push({
        id: `${Date.now()}-${i}-${file.name}`,
        file,
        error: formatError(err, '上传附件失败，请稍后重试'),
      });
    }
  }
  return { succeededCount, failures };
}

export const DocAttachmentsDrawer: React.FC<DocAttachmentsDrawerProps> = ({
  isOpen,
  docId,
  docTitle,
  canEdit,
  isLocked,
  listRevision,
  onClose,
}) => {
  const [attachments, setAttachments] = useState<AttachmentDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [listLoaded, setListLoaded] = useState(false);
  const [attempt, retry] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<AttachmentUploadProgress | null>(null);
  const [failedUploads, setFailedUploads] = useState<FailedAttachmentUpload[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [confirmDeleteAtt, setConfirmDeleteAtt] = useState<AttachmentDto | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeDocIdRef = useRef(docId);
  activeDocIdRef.current = docId;
  const workspaceId = kbStore.findDoc(docId)?.workspaceId || kbStore.getActiveWorkspace()?.id;
  const availability = useTeamAvailability(workspaceId);
  const isOfflineMode = availability !== 'ready';

  useEffect(() => {
    setFailedUploads([]);
    setUploadProgress(null);
    setUploading(false);
  }, [docId]);

  useEffect(() => {
    if (!isOpen || !docId) return;
    setListLoaded(false);
    if (isOfflineMode) {
      setLoading(false);
      setError('');
      setAttachments([]);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setAttachments([]);
    void apiClient.getDocumentAttachments(docId)
      .then((list) => {
        if (active) {
          setAttachments(list);
          setListLoaded(true);
        }
      })
      .catch((err: unknown) => {
        if (active) setError(formatApiErrorMessage(err, '文档附件暂不可用'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [isOpen, docId, listRevision, isOfflineMode, attempt]);

  const handleDownload = async (att: AttachmentDto) => {
    setBusyId(att.id);
    setError('');
    try {
      const { downloadUrl, filename } = await apiClient.getAttachmentDownloadUrl(att.id);
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = filename || att.filename;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } catch (err) {
      setError(err instanceof Error ? err.message : '获取下载链接失败');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (att: AttachmentDto) => {
    setConfirmDeleteAtt(att);
  };

  const runUploadBatch = async (files: File[]) => {
    if (files.length === 0 || !docId || isOfflineMode || !canEdit || isLocked) return;
    const currentDocId = docId;
    const targetWorkspaceId = workspaceId;
    setUploading(true);
    setError('');

    try {
      const { succeededCount, failures: newFailures } = await executeAttachmentUploadBatch(
        files,
        (file) => apiClient.uploadAttachment(file, targetWorkspaceId, currentDocId),
        (progress) => {
          if (activeDocIdRef.current === currentDocId) {
            setUploadProgress(progress);
          }
        },
      );

      if (activeDocIdRef.current !== currentDocId) return;

      if (newFailures.length > 0) {
        setFailedUploads((prev) => [...prev, ...newFailures]);
        setError(
          succeededCount > 0
            ? `${succeededCount} 个文件上传成功，${newFailures.length} 个失败，可在下方单独重试`
            : `${newFailures.length} 个文件上传失败，可在下方重试`,
        );
      }
      if (succeededCount > 0) {
        // Use the same loader so a successful read also recovers an unknown list.
        retry((n) => n + 1);
      }
    } finally {
      if (activeDocIdRef.current === currentDocId) {
        setUploading(false);
        setUploadProgress(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    await runUploadBatch(Array.from(files));
  };

  const handleRetryFailedUpload = async (item: { id: string; file: File; error: string }) => {
    setFailedUploads((prev) => prev.filter((entry) => entry.id !== item.id));
    await runUploadBatch([item.file]);
  };

  const executeDelete = async (att: AttachmentDto) => {
    setBusyId(att.id);
    setError('');
    try {
      await apiClient.deleteAttachment(att.id);
      setAttachments((prev) => prev.filter((item) => item.id !== att.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除附件失败');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent
        widthClass="max-w-md"
        className="overscroll-contain"
        onOpenAutoFocus={() => {
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          if (returnFocus.current?.isConnected) {
            event.preventDefault();
            returnFocus.current.focus();
          }
        }}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--nt-line)] bg-[var(--nt-surface)]">
          <div className="flex items-center gap-2 min-w-0">
            <Paperclip size={16} className="text-[var(--nt-accent)] flex-shrink-0" />
            <div className="min-w-0">
              <DialogTitle className="text-sm font-semibold text-[var(--nt-ink)]">
                文档附件{!isOfflineMode && listLoaded ? ` (${attachments.length})` : ''}
              </DialogTitle>
              <DialogDescription className="text-[11px] text-[var(--nt-muted)] truncate">{docTitle}</DialogDescription>
            </div>
          </div>
          <DialogClose
            type="button"
            aria-label="关闭文档附件"
            className="nt-icon-btn p-1.5"
          >
            <X size={16} />
          </DialogClose>
        </div>

        {error && (
          <p role="alert" className="px-4 py-2.5 text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border-b border-[var(--nt-line)]">
            {error}
          </p>
        )}

        {!isOfflineMode && (
          <div className="flex items-center justify-between gap-2 border-b border-[var(--nt-line)] bg-[var(--nt-surface)] px-4 py-2.5 text-xs">
            {canEdit && !isLocked ? (
              <>
                <span className="text-[11px] text-[var(--nt-muted)]">
                  支持将文档资料、PDF、压缩包或图片直接挂载到当前页面
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  aria-label="选择要上传的附件文件"
                  className="hidden"
                  onChange={(e) => void handleUploadFiles(e.target.files)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="accent"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-7 shrink-0 gap-1.5 px-2.5 text-[11.5px]"
                >
                  {uploading ? (
                    <>
                      <Loader2 size={12} className="animate-spin" />
                      <span>
                        {uploadProgress
                          ? `上传 ${uploadProgress.current}/${uploadProgress.total}`
                          : '上传中…'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Upload size={12} />
                      <span>上传文件</span>
                    </>
                  )}
                </Button>
              </>
            ) : (
              <span className="flex items-center gap-1.5 text-[11px] text-[var(--nt-muted)]">
                <Lock size={12} className="shrink-0 text-[var(--nt-subtle)]" aria-hidden="true" />
                <span>
                  {isLocked ? '当前文档已定稿锁定，附件仅支持下载查看' : '当前为只读权限，仅支持下载附件'}
                </span>
              </span>
            )}
          </div>
        )}

        {uploadProgress && (
          <div
            role="status"
            className="border-b border-[var(--nt-line)] bg-[var(--nt-surface)] px-4 py-1.5 text-[11px] text-[var(--nt-muted)] truncate"
          >
            正在上传 ({uploadProgress.current}/{uploadProgress.total})：{uploadProgress.name}
          </div>
        )}

        {failedUploads.length > 0 && canEdit && !isLocked && !isOfflineMode && (
          <div className="border-b border-[var(--nt-line)] bg-rose-500/5 px-4 py-2 space-y-1.5">
            <div className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
              待重试文件（{failedUploads.length}）
            </div>
            {failedUploads.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/20 bg-[var(--nt-surface)] px-2.5 py-1.5 text-[11px]"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-[var(--nt-ink)]" title={item.file.name}>
                    {item.file.name}
                  </div>
                  <div className="truncate text-rose-600 dark:text-rose-400" title={item.error}>
                    {item.error}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={uploading}
                    onClick={() => void handleRetryFailedUpload(item)}
                    className="h-6 px-2 text-[11px]"
                  >
                    重试
                  </Button>
                  <button
                    type="button"
                    aria-label={`移除失败文件 ${item.file.name}`}
                    onClick={() =>
                      setFailedUploads((prev) => prev.filter((entry) => entry.id !== item.id))
                    }
                    className="nt-icon-btn p-1 text-[var(--nt-subtle)]"
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[var(--nt-canvas)]">
          {isOfflineMode ? (
            <div className="rounded-xl border border-dashed border-[var(--nt-line-strong)] bg-[var(--nt-surface)] px-5 py-10 text-center space-y-2">
              <Paperclip size={20} className="mx-auto text-[var(--nt-subtle)]" aria-hidden="true" />
              <div className="text-xs font-medium text-[var(--nt-ink)]">
                {availability === 'demo' ? '本地离线体验模式' : '附件不可用'}
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--nt-muted)]">
                {availability === 'demo'
                  ? '当前为本地离线体验模式，启动后端服务后可上传与管理文档附件'
                  : teamRequirement(availability, '查看和管理文档附件')}
              </p>
            </div>
          ) : loading ? (
            <div role="status" className="py-12 text-center text-xs text-[var(--nt-subtle)]">正在加载附件...</div>
          ) : !listLoaded ? (
            error && <Button variant="outline" size="sm" onClick={() => retry((n) => n + 1)}>重试读取附件</Button>
          ) : attachments.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--nt-subtle)]">
              当前文档尚未上传附件{canEdit && !isLocked ? '，点击上方“上传文件”即可添加' : ''}
            </div>
          ) : (
            attachments.map((att) => (
              <div
                key={att.id}
                className="p-3 rounded-xl border border-[var(--nt-line)] bg-[var(--nt-surface)] flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {att.mimeType?.startsWith('image/') ? (
                    <ImageIcon size={16} className="text-[var(--nt-accent)] flex-shrink-0" />
                  ) : (
                    <FileText size={16} className="text-[var(--nt-accent)] flex-shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--nt-ink)] truncate" title={att.filename}>
                      {att.filename}
                    </div>
                    <div className="text-[11px] text-[var(--nt-muted)]">
                      {formatBytes(att.fileSize)} · {att.uploaderName || '成员'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    disabled={busyId === att.id}
                    onClick={() => void handleDownload(att)}
                    className="nt-icon-btn p-1.5 text-[var(--nt-accent)]"
                    aria-label={`下载 ${att.filename}`}
                    title="下载附件"
                  >
                    <Download size={14} />
                  </button>
                  {canEdit && !isLocked && (
                    <button
                      type="button"
                      disabled={busyId === att.id}
                      onClick={() => void handleDelete(att)}
                      className="p-1.5 hover:bg-rose-500/15 rounded text-[var(--nt-subtle)] hover:text-rose-500 transition-colors"
                      aria-label={`删除 ${att.filename}`}
                      title="删除附件"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </SheetContent>

      <ConfirmDialog
        open={Boolean(confirmDeleteAtt)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteAtt(null);
        }}
        title="删除文档附件"
        description={`确定删除附件 "${confirmDeleteAtt?.filename || ''}" 吗？若无其他文档引用，将同时从对象存储物理清理。`}
        confirmText="确认删除"
        onConfirm={async () => {
          if (confirmDeleteAtt) await executeDelete(confirmDeleteAtt);
        }}
      />
    </Dialog>
  );
};
