import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  RefreshCw,
  Download,
  Shield,
  ChevronLeft,
  ChevronRight,
  Code,
  Copy,
  Check,
  X,
} from 'lucide-react';
import { type AuditAction, type AuditLogDto } from '@syncnote/shared';
import { toast } from 'sonner';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { apiClient } from '../../../services/apiClient';
import { teamRequirement, useTeamAvailability } from '../../../hooks/useTeamAvailability';
import { copyTextToClipboard } from '../../../lib/clipboard';
import { formatApiErrorMessage } from '../../../lib/errorMessage';
import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, DateTimeField } from '../../ui';

interface AuditLogConsoleProps {
  workspaceId?: string;
}

const ACTION_LABELS = {
  USER_REGISTER: '用户注册',
  USER_LOGIN: '用户登录',
  WORKSPACE_CREATE: '创建空间',
  WORKSPACE_DELETE: '删除空间',
  WORKSPACE_OWNER_TRANSFER: '转移所有权',
  MEMBER_ADD: '添加成员',
  MEMBER_ROLE_UPDATE: '变更成员角色',
  MEMBER_REMOVE: '移出成员',
  DOC_CREATE: '新建文档',
  DOC_TITLE_UPDATE: '更新文档标题',
  DOC_META_UPDATE: '更新文档信息',
  DOC_MOVE: '移动文档',
  DOC_LOCK: '将文档定稿',
  DOC_UNLOCK: '解除定稿',
  DOC_FORCE_UNLOCK: '强制解除定稿',
  DOC_TRASH: '移入回收站',
  DOC_RESTORE: '从回收站恢复',
  DOC_PURGE: '永久删除文档',
  TRASH_EMPTY: '清空回收站',
  VERSION_CREATE: '保存版本',
  VERSION_RESTORE: '恢复历史版本',
  ACL_CHANGE: '变更文档权限',
  SHARE_CREATE: '创建分享链接',
  SHARE_REVOKE: '撤销分享链接',
  ATTACHMENT_UPLOAD: '上传附件',
  ATTACHMENT_DELETE: '删除附件',
  KNOWLEDGE_MAINTAINER_CHANGE: '变更文档维护人',
  KNOWLEDGE_REVIEW_RECORD: '记录文档核验',
  TEMPLATE_CREATE: '创建空间模板',
  TEMPLATE_UPDATE: '更新空间模板',
  TEMPLATE_DELETE: '删除空间模板',
} satisfies Record<AuditAction, string>;

export function getAuditActionLabel(action: string): string {
  return Object.prototype.hasOwnProperty.call(ACTION_LABELS, action)
    ? ACTION_LABELS[action as AuditAction]
    : action;
}

export const AuditLogConsole: React.FC<AuditLogConsoleProps> = ({ workspaceId }) => {
  const currentWsId = workspaceId || kbStore.getActiveWorkspace()?.id;
  const availability = useTeamAvailability(currentWsId);
  const isOnline = availability === 'ready';
  const requestSeq = useRef(0);
  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedAction, setSelectedAction] = useState<string>('ALL');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const invalidTimeRange = Boolean(startAt && endAt && new Date(startAt).getTime() > new Date(endAt).getTime());
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [hasMore, setHasMore] = useState(false);
  const [detailModalLog, setDetailModalLog] = useState<AuditLogDto | null>(null);
  const [copiedDetails, setCopiedDetails] = useState(false);

  const fetchLogs = useCallback(
    async (currentPage: number, actionFilter: string) => {
      const seq = ++requestSeq.current;
      setLogs([]);
      setHasMore(false);
      setErrorMsg('');
      if (!currentWsId || !isOnline || invalidTimeRange) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const offset = (currentPage - 1) * pageSize;
        const actionParam = actionFilter === 'ALL' ? undefined : actionFilter;
        const query = {
          action: actionParam,
          startAt: startAt ? new Date(startAt).toISOString() : undefined,
          endAt: endAt ? new Date(endAt).toISOString() : undefined,
          limit: pageSize + 1,
          offset,
        };
        const result = await apiClient.getAuditLogs(currentWsId, query);
        if (seq !== requestSeq.current) return;

        if (result.length > pageSize) {
          setHasMore(true);
          setLogs(result.slice(0, pageSize));
        } else {
          setHasMore(false);
          setLogs(result);
        }
      } catch (err) {
        if (seq === requestSeq.current) setErrorMsg(formatApiErrorMessage(err, '加载审计日志失败，请确认权限或稍后重试'));
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [currentWsId, pageSize, startAt, endAt, isOnline, invalidTimeRange],
  );

  useEffect(() => {
    setPage(1);
    void fetchLogs(1, selectedAction);
    return () => { requestSeq.current += 1; };
  }, [fetchLogs, selectedAction]);

  const handlePrevPage = () => {
    if (page > 1) {
      const prev = page - 1;
      setPage(prev);
      fetchLogs(prev, selectedAction);
    }
  };

  const handleNextPage = () => {
    if (hasMore) {
      const next = page + 1;
      setPage(next);
      fetchLogs(next, selectedAction);
    }
  };

  const handleRefresh = () => {
    fetchLogs(page, selectedAction);
  };

  // Export to CSV with UTF-8 BOM
  const escapeCsvCell = (raw: string) => `"${raw.replace(/"/g, '""')}"`;
  const handleExportCsv = () => {
    if (logs.length === 0) return;
    const headers = ['时间', '操作者', '事件类型', '目标文档ID', '目标文档标题', '客户端IP', '操作详情'];
    const rows = logs.map((log) => [
      formatDate(log.createdAt),
      log.username || '系统/匿名',
      getAuditActionLabel(log.action),
      log.docId || '-',
      log.docTitle || '-',
      log.ipAddress || '-',
      log.details ? JSON.stringify(log.details) : '-',
    ]);

    const csvContent =
      '\uFEFF' +
      [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `noter_audit_logs_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const formatDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    } catch {
      return dateStr;
    }
  };

  if (!isOnline) {
    return (
      <div className="min-w-0 space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink">
              <Shield size={17} className="text-accent" aria-hidden="true" /> 操作审计
            </h3>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">查阅这个空间的文档、权限、分享与成员变更记录。</p>
          </div>
        </header>
        <div className="rounded-xl border border-dashed border-line bg-surface px-5 py-10 text-center">
          <Shield size={24} strokeWidth={1.5} className="mx-auto mb-2.5 text-ink-subtle" aria-hidden="true" />
          <p className="font-medium text-ink">
            {availability === 'demo' ? '本地离线体验模式' : '操作审计暂不可用'}
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
            {availability === 'demo'
              ? '当前为本地离线体验模式，启动后端服务后即可查看真实操作审计记录'
              : teamRequirement(availability, '查看操作审计')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink">
            <Shield size={17} className="text-accent" aria-hidden="true" /> 操作审计
          </h3>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">查阅这个空间的文档、权限、分享与成员变更记录。</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={logs.length === 0} onClick={handleExportCsv} title="导出当前页的审计记录">
            <Download size={14} aria-hidden="true" />导出 CSV
          </Button>
          <Button variant="ghost" size="icon" onClick={handleRefresh} disabled={loading}
            title="刷新日志" aria-label="刷新审计日志">
            <RefreshCw size={15} aria-hidden="true" className={loading ? 'motion-safe:animate-spin text-accent' : ''} />
          </Button>
        </div>
      </header>

      <div className="nt-audit-filters grid grid-cols-1 gap-3 border-y border-line py-3 sm:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-1.5 text-[11.5px] font-medium leading-none text-ink-muted">
          <span>事件类型</span>
          <Select value={selectedAction} onValueChange={setSelectedAction}>
            <SelectTrigger
              aria-label="事件类型"
              className="h-9 w-full pl-2.5 text-[13px] font-normal text-ink"
            >
              <SelectValue>{selectedAction === 'ALL' ? '全部操作' : (ACTION_LABELS[selectedAction as AuditAction] ?? selectedAction)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">全部操作</SelectItem>
              {Object.entries(ACTION_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5 text-[11.5px] font-medium leading-none text-ink-muted">
          <span>开始时间</span>
          <DateTimeField
            type="datetime-local"
            value={startAt}
            onChange={setStartAt}
            placeholder="选择开始时间"
            aria-label="开始时间"
            invalid={invalidTimeRange}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5 text-[11.5px] font-medium leading-none text-ink-muted">
          <span>结束时间</span>
          <DateTimeField
            type="datetime-local"
            value={endAt}
            onChange={setEndAt}
            placeholder="选择结束时间"
            aria-label="结束时间"
            invalid={invalidTimeRange}
          />
        </div>
      </div>
      {invalidTimeRange && (
        <p role="alert" className="text-xs text-status-danger">
          开始时间不能晚于结束时间，请调整后再筛选。
        </p>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-400"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={handleRefresh}
            className="shrink-0 rounded border border-rose-500/30 px-2.5 py-0.5 text-[11px] font-medium hover:bg-rose-500/15"
          >
            重试
          </button>
        </div>
      )}

      {/* Main Table or Clean Empty State */}
      {loading && logs.length === 0 ? (
        <div role="status" className="border-y border-line py-9 px-4 text-center text-[13px] text-ink-muted">
          <RefreshCw size={20} className="animate-spin mx-auto mb-2.5 text-[var(--nt-accent)]" />
          <p>正在加载审计记录…</p>
        </div>
      ) : errorMsg ? null : logs.length === 0 ? (
        <div className="overflow-hidden rounded-lg border border-line">
          <div className="py-12 px-6 text-center text-xs text-[var(--nt-muted)]">
            <Shield size={24} strokeWidth={1.5} className="mx-auto mb-2.5 text-[var(--nt-subtle)]" />
            {!isOnline ? (
              <>
                <p className="font-medium text-[var(--nt-ink)]">审计记录暂不可用</p>
                <p className="mt-1 text-[var(--nt-subtle)]">
                  {teamRequirement(availability, '查看审计记录')}
                </p>
              </>
            ) : (
              <p className="text-[var(--nt-subtle)]">没有符合当前筛选条件的审计记录。</p>
            )}
          </div>
          {page > 1 && (
            <div className="flex items-center justify-between px-4 py-2 bg-[var(--nt-surface)] border-t border-[var(--nt-line)] text-xs text-[var(--nt-muted)]">
              <span>第 {page} 页</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handlePrevPage}
                  disabled={page <= 1 || loading}
                  className="p-1 rounded border border-[var(--nt-line)] bg-[var(--nt-canvas)] hover:bg-[var(--nt-hover)] text-[var(--nt-ink)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  title="上一页"
                  aria-label="上一页"
                >
                  <ChevronLeft size={14} />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-line">
          <ul aria-label="审计记录" className="divide-y divide-line">
            {logs.map((log) => {
              const label = getAuditActionLabel(log.action);
              return (
                <li key={log.id} className="flex min-w-0 items-start gap-3 px-3 py-3 sm:px-4">
                  <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-subtle text-xs font-medium text-ink">
                    {log.userAvatar
                      ? <img src={log.userAvatar} alt="" className="h-8 w-8 rounded-md object-cover" />
                      : (log.username || '系').slice(0, 1)}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px]">
                      <strong className="font-semibold">{label}</strong>
                      <span className="min-w-0 break-words text-ink-muted" title={log.docTitle || undefined}>
                        {log.docTitle || (log.docId ? '文档 ' + log.docId.slice(0, 8) : '空间级操作')}
                      </span>
                    </p>
                    <p className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-ink-muted">
                      <span className="min-w-0 break-all">{log.username || '系统或访客'}</span>
                      <time dateTime={log.createdAt}>{formatDate(log.createdAt)}</time>
                      {log.ipAddress && <span className="break-all">{log.ipAddress}</span>}
                    </p>
                  </div>
                  {log.details && (
                    <Button variant="ghost" size="sm" onClick={() => setDetailModalLog(log)} aria-label={'查看 ' + label + ' 操作详情'} className="shrink-0">
                      详情
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>

          {/* Pagination Bar */}
          <div className="flex items-center justify-between px-4 py-2 bg-[var(--nt-surface)] border-t border-[var(--nt-line)] text-xs text-[var(--nt-muted)]">
            <div>
              <span>第 {page} 页</span>
              {logs.length > 0 && <span className="ml-1">（展示 {logs.length} 条记录）</span>}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handlePrevPage}
                disabled={page <= 1 || loading}
                className="p-1 rounded border border-[var(--nt-line)] bg-[var(--nt-canvas)] hover:bg-[var(--nt-hover)] text-[var(--nt-ink)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                title="上一页"
                aria-label="上一页"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                onClick={handleNextPage}
                disabled={!hasMore || loading}
                className="p-1 rounded border border-[var(--nt-line)] bg-[var(--nt-canvas)] hover:bg-[var(--nt-hover)] text-[var(--nt-ink)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                title="下一页"
                aria-label="下一页"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* JSON Details Dialog */}
      <Dialog
        open={Boolean(detailModalLog)}
        onOpenChange={(open) => {
          if (!open) {
            setDetailModalLog(null);
            setCopiedDetails(false);
          }
        }}
      >
        <DialogContent className="max-w-lg overflow-hidden p-0">
          <div className="flex items-center justify-between px-4 py-3 border-b border-line bg-surface">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Code size={15} className="text-accent shrink-0" />
                <DialogTitle className="text-xs font-semibold text-ink truncate">
                  操作详情：{detailModalLog ? getAuditActionLabel(detailModalLog.action) : ''}
                </DialogTitle>
              </div>
              <DialogDescription className="sr-only">
                审计日志结构化详情 JSON 载荷
              </DialogDescription>
            </div>
            <div className="flex items-center gap-1">
              {detailModalLog && (
                <button
                  type="button"
                  aria-label="复制详情 JSON"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(
                      JSON.stringify(detailModalLog.details, null, 2),
                    );
                    if (ok) {
                      setCopiedDetails(true);
                      toast.success('详情 JSON 已复制');
                      setTimeout(() => setCopiedDetails(false), 1800);
                    } else {
                      toast.error('复制失败，请手动选中复制');
                    }
                  }}
                  className="nt-icon-btn inline-flex items-center gap-1 px-2 py-1 text-[11px]"
                >
                  {copiedDetails ? <Check size={12} className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={12} />}
                  <span>{copiedDetails ? '已复制' : '复制'}</span>
                </button>
              )}
              <DialogClose type="button" aria-label="关闭操作详情" className="nt-icon-btn p-1">
                <X size={15} />
              </DialogClose>
            </div>
          </div>
          <div className="p-4 bg-subtle text-ink text-xs font-mono max-h-[360px] overflow-auto">
            <pre className="whitespace-pre-wrap break-all">
              {detailModalLog ? JSON.stringify(detailModalLog.details, null, 2) : ''}
            </pre>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
