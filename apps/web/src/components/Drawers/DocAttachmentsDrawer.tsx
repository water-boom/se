import React, { useEffect, useRef, useState } from 'react';
import { X, Paperclip, Download, Trash2, FileText } from 'lucide-react';
import { AttachmentDto } from '@syncnote/shared';
import { apiClient } from '../../services/apiClient';
import { Dialog, DialogClose, DialogDescription, DialogTitle, SheetContent } from '../ui/dialog';
import { ConfirmDialog } from '../ui';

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
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [confirmDeleteAtt, setConfirmDeleteAtt] = useState<AttachmentDto | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen || !docId) return;
    let active = true;
    setLoading(true);
    setError('');
    setAttachments([]);
    void apiClient.getDocumentAttachments(docId)
      .then((list) => {
        if (active) setAttachments(list);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : '加载文档附件失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [isOpen, docId, listRevision]);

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
                文档附件 ({attachments.length})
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

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[var(--nt-canvas)]">
          {loading ? (
            <div role="status" className="py-12 text-center text-xs text-[var(--nt-subtle)]">正在加载附件...</div>
          ) : attachments.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--nt-subtle)]">当前文档尚未上传附件</div>
          ) : (
            attachments.map((att) => (
              <div
                key={att.id}
                className="p-3 rounded-xl border border-[var(--nt-line)] bg-[var(--nt-surface)] flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText size={16} className="text-[var(--nt-accent)] flex-shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--nt-ink)] truncate">{att.filename}</div>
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
