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
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [confirmDeleteAtt, setConfirmDeleteAtt] = useState<AttachmentDto | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const workspaceId = kbStore.findDoc(docId)?.workspaceId || kbStore.getActiveWorkspace()?.id;
  const availability = useTeamAvailability(workspaceId);
  const isOfflineMode = availability !== 'ready';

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

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !docId || isOfflineMode || !canEdit || isLocked) return;
    setUploading(true);
    setError('');
    try {
      const workspaceId = kbStore.getActiveWorkspace()?.id;
      for (const file of Array.from(files)) {
        await apiClient.uploadAttachment(file, workspaceId, docId);
      }
      // Use the same loader so a successful read also recovers an unknown list.
      retry((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传附件失败，请稍后重试');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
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
                      <span>上传中…</span>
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
