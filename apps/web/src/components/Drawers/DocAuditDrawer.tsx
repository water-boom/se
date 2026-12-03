import React, { useEffect, useRef, useState } from 'react';
import { X, Clock, User } from 'lucide-react';
import { AuditLogDto } from '@syncnote/shared';
import { apiClient } from '../../services/apiClient';
import { Dialog, DialogClose, DialogDescription, DialogTitle, SheetContent } from '../ui/dialog';
import { formatApiErrorMessage } from '../../lib/errorMessage';

export interface DocAuditDrawerProps {
  isOpen: boolean;
  docId: string;
  docTitle: string;
  onClose: () => void;
}

const ACTION_LABELS: Record<string, string> = {
  DOC_CREATE: '创建文档',
  DOC_TITLE_UPDATE: '修改文档标题',
  DOC_META_UPDATE: '更新文档图标或封面',
  DOC_MOVE: '移动文档位置',
  DOC_LOCK: '开启定稿锁定',
  DOC_UNLOCK: '解除定稿锁定',
  DOC_FORCE_UNLOCK: '管理员强制解锁',
  DOC_TRASH: '移入回收站',
  DOC_RESTORE: '从回收站恢复',
  DOC_PURGE: '彻底粉碎文档',
  VERSION_CREATE: '创建版本快照',
  VERSION_RESTORE: '恢复历史版本',
  ACL_CHANGE: '变更受限权限',
  SHARE_CREATE: '创建分享链接',
  SHARE_REVOKE: '撤销分享链接',
  ATTACHMENT_UPLOAD: '上传文档附件',
  ATTACHMENT_DELETE: '删除文档附件',
};

export const DocAuditDrawer: React.FC<DocAuditDrawerProps> = ({
  isOpen,
  docId,
  docTitle,
  onClose,
}) => {
  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen || !docId) return;
    let active = true;
    setLoading(true);
    setError('');
    apiClient
      .getDocumentAuditLogs(docId)
      .then((list) => {
        if (active) setLogs(list);
      })
      .catch((err) => {
        if (active) {
          setError(formatApiErrorMessage(err, '加载修改记录失败'));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, docId]);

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
            <Clock size={16} className="text-[var(--nt-accent)] flex-shrink-0" />
            <div className="min-w-0">
              <DialogTitle className="text-sm font-semibold text-[var(--nt-ink)]">
                文档修改记录
              </DialogTitle>
              <DialogDescription className="text-[11px] text-[var(--nt-muted)] truncate">
                {docTitle}
              </DialogDescription>
            </div>
          </div>
          <DialogClose
            type="button"
            aria-label="关闭修改记录"
            className="nt-icon-btn p-1.5"
          >
            <X size={16} />
          </DialogClose>
        </div>

        {error && (
          <p
            role="alert"
            className="px-4 py-2.5 text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border-b border-[var(--nt-line)]"
          >
            {error}
          </p>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[var(--nt-canvas)]">
          {loading ? (
            <div role="status" aria-live="polite" className="py-12 text-center text-xs text-[var(--nt-subtle)]">
              正在加载操作记录...
            </div>
          ) : logs.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--nt-subtle)]">暂无当前文档的操作记录</div>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className="p-3 rounded-xl border border-[var(--nt-line)] bg-[var(--nt-surface)] text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--nt-accent)]">
                    {ACTION_LABELS[log.action] || log.action}
                  </span>
                  <span className="text-[11px] text-[var(--nt-subtle)]">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--nt-muted)]">
                  <User size={11} className="text-[var(--nt-subtle)]" />
                  <span>{log.username || '系统 / 成员'}</span>
                  {log.details?.sourceVersion && (
                    <span className="text-[var(--nt-subtle)]">· 目标版本 V{log.details.sourceVersion}</span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </SheetContent>
    </Dialog>
  );
};
