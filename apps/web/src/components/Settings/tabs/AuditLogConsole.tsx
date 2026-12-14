import React, { useState, useEffect, useCallback } from 'react';
import {
  RefreshCw,
  Download,
  Filter,
  Shield,
  Clock,
  FileText,
  ChevronLeft,
  ChevronRight,
  Code,
  Copy,
  Check,
  X,
} from 'lucide-react';
import { AuditLogDto } from '@syncnote/shared';
import { toast } from 'sonner';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { apiClient } from '../../../services/apiClient';
import { copyTextToClipboard } from '../../../lib/clipboard';
import { formatApiErrorMessage } from '../../../lib/errorMessage';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';

interface AuditLogConsoleProps {
  workspaceId?: string;
}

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

const ACTION_LABELS: Record<string, { label: string; color: string; bg: string; border: string }> = {
  USER_REGISTER: { label: '用户注册', color: 'text-indigo-700 dark:text-indigo-300', bg: 'bg-indigo-50 dark:bg-indigo-500/15', border: 'border-indigo-200 dark:border-indigo-500/30' },
  USER_LOGIN: { label: '用户登录', color: 'text-blue-700 dark:text-blue-300', bg: 'bg-blue-50 dark:bg-blue-500/15', border: 'border-blue-200 dark:border-blue-500/30' },
  WORKSPACE_CREATE: { label: '创建空间', color: 'text-emerald-700 dark:text-emerald-300', bg: 'bg-emerald-50 dark:bg-emerald-500/15', border: 'border-emerald-200 dark:border-emerald-500/30' },
  WORKSPACE_DELETE: { label: '解散空间', color: 'text-rose-700 dark:text-rose-300', bg: 'bg-rose-50 dark:bg-rose-500/15', border: 'border-rose-200 dark:border-rose-500/30' },
  WORKSPACE_OWNER_TRANSFER: { label: '移交所有权', color: 'text-amber-700 dark:text-amber-300', bg: 'bg-amber-50 dark:bg-amber-500/15', border: 'border-amber-200 dark:border-amber-500/30' },
  MEMBER_ADD: { label: '新增成员', color: 'text-emerald-700 dark:text-emerald-300', bg: 'bg-emerald-50 dark:bg-emerald-500/15', border: 'border-emerald-200 dark:border-emerald-500/30' },
  MEMBER_ROLE_UPDATE: { label: '变更成员角色', color: 'text-violet-700 dark:text-violet-300', bg: 'bg-violet-50 dark:bg-violet-500/15', border: 'border-violet-200 dark:border-violet-500/30' },
  MEMBER_REMOVE: { label: '移除成员', color: 'text-rose-700 dark:text-rose-300', bg: 'bg-rose-50 dark:bg-rose-500/15', border: 'border-rose-200 dark:border-rose-500/30' },
  DOC_CREATE: { label: '新建文档', color: 'text-emerald-700 dark:text-emerald-300', bg: 'bg-emerald-50 dark:bg-emerald-500/15', border: 'border-emerald-200 dark:border-emerald-500/30' },
  DOC_TITLE_UPDATE: { label: '重命名', color: 'text-sky-700 dark:text-sky-300', bg: 'bg-sky-50 dark:bg-sky-500/15', border: 'border-sky-200 dark:border-sky-500/30' },
  DOC_META_UPDATE: { label: '更新图标/封面', color: 'text-sky-700 dark:text-sky-300', bg: 'bg-sky-50 dark:bg-sky-500/15', border: 'border-sky-200 dark:border-sky-500/30' },
  DOC_MOVE: { label: '移动位置', color: 'text-amber-700 dark:text-amber-300', bg: 'bg-amber-50 dark:bg-amber-500/15', border: 'border-amber-200 dark:border-amber-500/30' },
  DOC_LOCK: { label: '独占加锁', color: 'text-orange-700 dark:text-orange-300', bg: 'bg-orange-50 dark:bg-orange-500/15', border: 'border-orange-200 dark:border-orange-500/30' },
  DOC_UNLOCK: { label: '释放锁', color: 'text-gray-700 dark:text-zinc-300', bg: 'bg-gray-100 dark:bg-zinc-500/15', border: 'border-gray-200 dark:border-zinc-500/30' },
  DOC_FORCE_UNLOCK: { label: '强制解锁', color: 'text-rose-700 dark:text-rose-300', bg: 'bg-rose-50 dark:bg-rose-500/15', border: 'border-rose-200 dark:border-rose-500/30' },
  DOC_TRASH: { label: '移入回收站', color: 'text-rose-700 dark:text-rose-300', bg: 'bg-rose-50 dark:bg-rose-500/15', border: 'border-rose-200 dark:border-rose-500/30' },
  DOC_RESTORE: { label: '恢复文档', color: 'text-teal-700 dark:text-teal-300', bg: 'bg-teal-50 dark:bg-teal-500/15', border: 'border-teal-200 dark:border-teal-500/30' },
  DOC_PURGE: { label: '彻底粉碎', color: 'text-red-700 dark:text-red-300', bg: 'bg-red-50 dark:bg-red-500/15', border: 'border-red-200 dark:border-red-500/30' },
  TRASH_EMPTY: { label: '清空回收站', color: 'text-red-700 dark:text-red-300', bg: 'bg-red-50 dark:bg-red-500/15', border: 'border-red-200 dark:border-red-500/30' },
  VERSION_CREATE: { label: '生成快照', color: 'text-purple-700 dark:text-purple-300', bg: 'bg-purple-50 dark:bg-purple-500/15', border: 'border-purple-200 dark:border-purple-500/30' },
  VERSION_RESTORE: { label: '回滚版本', color: 'text-amber-700 dark:text-amber-300', bg: 'bg-amber-50 dark:bg-amber-500/15', border: 'border-amber-200 dark:border-amber-500/30' },
  ACL_CHANGE: { label: '变更权限', color: 'text-violet-700 dark:text-violet-300', bg: 'bg-violet-50 dark:bg-violet-500/15', border: 'border-violet-200 dark:border-violet-500/30' },
  SHARE_CREATE: { label: '开启分享', color: 'text-cyan-700 dark:text-cyan-300', bg: 'bg-cyan-50 dark:bg-cyan-500/15', border: 'border-cyan-200 dark:border-cyan-500/30' },
  SHARE_REVOKE: { label: '吊销分享', color: 'text-slate-700 dark:text-slate-300', bg: 'bg-slate-100 dark:bg-slate-500/15', border: 'border-slate-200 dark:border-slate-500/30' },
  ATTACHMENT_UPLOAD: { label: '上传附件', color: 'text-blue-700 dark:text-blue-300', bg: 'bg-blue-50 dark:bg-blue-500/15', border: 'border-blue-200 dark:border-blue-500/30' },
  ATTACHMENT_DELETE: { label: '删除附件', color: 'text-red-700 dark:text-red-300', bg: 'bg-red-50 dark:bg-red-500/15', border: 'border-red-200 dark:border-red-500/30' },
};

export const AuditLogConsole: React.FC<AuditLogConsoleProps> = ({ workspaceId }) => {
  const currentWsId = workspaceId || kbStore.getActiveWorkspace()?.id;
  const isOnline = isKbStoreOnline();
  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedAction, setSelectedAction] = useState<string>('ALL');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [hasMore, setHasMore] = useState(false);
  const [detailModalLog, setDetailModalLog] = useState<AuditLogDto | null>(null);
  const [copiedDetails, setCopiedDetails] = useState(false);

  const fetchLogs = useCallback(
    async (currentPage: number, actionFilter: string) => {
      if (!currentWsId) return;
      if (!isKbStoreOnline()) {
        setLogs([]);
        setHasMore(false);
        setErrorMsg('');
        setLoading(false);
        return;
      }
      setLoading(true);
      setErrorMsg('');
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

        if (result.length > pageSize) {
          setHasMore(true);
          setLogs(result.slice(0, pageSize));
        } else {
          setHasMore(false);
          setLogs(result);
        }
      } catch (err) {
        setErrorMsg(formatApiErrorMessage(err, '加载审计日志失败，请确认权限或稍后重试'));
      } finally {
        setLoading(false);
      }
    },
    [currentWsId, pageSize, startAt, endAt],
  );

  useEffect(() => {
    setPage(1);
    fetchLogs(1, selectedAction);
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
  const handleExportCsv = () => {
    if (logs.length === 0) return;
    const headers = ['时间', '操作者', '事件类型', '目标文档ID', '目标文档标题', '客户端IP', '操作详情'];
    const rows = logs.map((log) => [
      formatDate(log.createdAt),
      log.username || '系统/匿名',
      ACTION_LABELS[log.action]?.label || log.action,
      log.docId || '-',
      log.docTitle || '-',
      log.ipAddress || '-',
      log.details ? JSON.stringify(log.details).replace(/"/g, '""') : '-',
    ]);

    const csvContent =
      '\uFEFF' +
      [headers.join(','), ...rows.map((r) => r.map((field) => `"${field}"`).join(','))].join('\r\n');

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

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-[var(--nt-line)]">
        <div>
          <h3 className="text-base font-semibold text-[var(--nt-ink)] flex items-center gap-2">
            <Shield size={17} className="text-[var(--nt-accent)]" />
            全局操作审计日志
          </h3>
          <p className="text-xs text-[var(--nt-muted)] mt-1">
            企业级只读操作流水，详尽追溯文档生命周期、敏感加锁与权限更迭
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Action Filter */}
          <div className="relative flex items-center">
            <Filter size={13} className="absolute left-2.5 text-[var(--nt-subtle)] pointer-events-none" />
            <select
              aria-label="按事件类型筛选审计日志"
              value={selectedAction}
              onChange={(e) => setSelectedAction(e.target.value)}
              className="nt-input pl-8 pr-7 py-1 text-xs hover:bg-[var(--nt-hover)] cursor-pointer appearance-none"
            >
              <option value="ALL">全部操作类型</option>
              <option value="DOC_CREATE">新建文档 (DOC_CREATE)</option>
              <option value="DOC_TITLE_UPDATE">重命名 (DOC_TITLE_UPDATE)</option>
              <option value="DOC_META_UPDATE">更新图标/封面 (DOC_META_UPDATE)</option>
              <option value="DOC_MOVE">移动位置 (DOC_MOVE)</option>
              <option value="DOC_LOCK">独占加锁 (DOC_LOCK)</option>
              <option value="DOC_UNLOCK">释放加锁 (DOC_UNLOCK)</option>
              <option value="DOC_FORCE_UNLOCK">强制解锁 (DOC_FORCE_UNLOCK)</option>
              <option value="DOC_TRASH">移入回收站 (DOC_TRASH)</option>
              <option value="DOC_RESTORE">恢复文档 (DOC_RESTORE)</option>
              <option value="DOC_PURGE">彻底粉碎 (DOC_PURGE)</option>
              <option value="TRASH_EMPTY">清空回收站 (TRASH_EMPTY)</option>
              <option value="VERSION_CREATE">生成快照 (VERSION_CREATE)</option>
              <option value="VERSION_RESTORE">回滚版本 (VERSION_RESTORE)</option>
              <option value="ACL_CHANGE">变更权限 (ACL_CHANGE)</option>
              <option value="SHARE_CREATE">开启外链 (SHARE_CREATE)</option>
              <option value="SHARE_REVOKE">吊销分享 (SHARE_REVOKE)</option>
              <option value="ATTACHMENT_UPLOAD">上传附件 (ATTACHMENT_UPLOAD)</option>
              <option value="ATTACHMENT_DELETE">删除附件 (ATTACHMENT_DELETE)</option>
              <option value="MEMBER_ADD">新增成员 (MEMBER_ADD)</option>
              <option value="MEMBER_ROLE_UPDATE">变更成员角色 (MEMBER_ROLE_UPDATE)</option>
              <option value="MEMBER_REMOVE">移除成员 (MEMBER_REMOVE)</option>
              <option value="WORKSPACE_OWNER_TRANSFER">移交所有权 (WORKSPACE_OWNER_TRANSFER)</option>
            </select>
          </div>

          <label className="text-xs">
            开始时间
            <input className="nt-input ml-1" type="datetime-local" value={startAt} onChange={(event) => setStartAt(event.target.value)} />
          </label>
          <label className="text-xs">
            结束时间
            <input className="nt-input ml-1" type="datetime-local" value={endAt} onChange={(event) => setEndAt(event.target.value)} />
          </label>

          {/* Export CSV */}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={logs.length === 0}
            className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-[var(--nt-ink)] bg-[var(--nt-canvas)] border border-[var(--nt-line)] rounded-md hover:bg-[var(--nt-hover)] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Download size={13} />
            <span>导出 CSV</span>
          </button>

          {/* Refresh */}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className="nt-icon-btn p-1.5 border border-[var(--nt-line)]"
            title="刷新日志"
            aria-label="刷新审计日志"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin text-[var(--nt-accent)]' : ''} />
          </button>
        </div>
      </div>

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
        <div className="bg-[var(--nt-canvas)] border border-[var(--nt-line)] rounded-xl py-12 px-6 text-center text-xs text-[var(--nt-subtle)]">
          <RefreshCw size={20} className="animate-spin mx-auto mb-2.5 text-[var(--nt-accent)]" />
          <p>正在拉取空间审计流水...</p>
        </div>
      ) : logs.length === 0 ? (
        <div className="bg-[var(--nt-canvas)] border border-[var(--nt-line)] rounded-xl overflow-hidden">
          <div className="py-12 px-6 text-center text-xs text-[var(--nt-muted)]">
            <Shield size={24} strokeWidth={1.5} className="mx-auto mb-2.5 text-[var(--nt-subtle)]" />
            {!isOnline ? (
              <>
                <p className="font-medium text-[var(--nt-ink)]">本地离线体验模式</p>
                <p className="mt-1 text-[var(--nt-subtle)]">
                  当前为本地离线体验模式，启动后端服务后即可查看真实空间存储与操作审计流水
                </p>
              </>
            ) : (
              <p className="text-[var(--nt-subtle)]">当前筛选条件下暂无审计操作流水</p>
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
        <div className="bg-[var(--nt-canvas)] border border-[var(--nt-line)] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-[var(--nt-surface)] border-b border-[var(--nt-line)] text-[var(--nt-muted)] font-medium select-none">
                <tr className="whitespace-nowrap">
                  <th className="py-2.5 px-3.5 whitespace-nowrap">时间</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">操作者</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">事件类型</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">目标资源 / 页面</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">IP 地址</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">详情</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--nt-line)] text-[var(--nt-ink)]">
                {logs.map((log) => {
                  const meta = ACTION_LABELS[log.action] || {
                    label: log.action,
                    color: 'text-[var(--nt-ink)]',
                    bg: 'bg-[var(--nt-surface)]',
                    border: 'border-[var(--nt-line)]',
                  };
                  return (
                    <tr key={log.id} className="hover:bg-[var(--nt-hover)] transition-colors">
                      {/* Timestamp */}
                      <td className="py-2 px-3.5 font-mono text-[11px] text-[var(--nt-muted)] whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Clock size={12} className="text-[var(--nt-subtle)] flex-shrink-0" />
                          <span>{formatDate(log.createdAt)}</span>
                        </div>
                      </td>

                      {/* Operator */}
                      <td className="py-2 px-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {log.userAvatar ? (
                            <img
                              src={log.userAvatar}
                              alt={log.username || 'avatar'}
                              className="w-5 h-5 rounded-full object-cover border border-[var(--nt-line)]"
                            />
                          ) : (
                            <div className="w-5 h-5 rounded-full bg-[var(--nt-accent-soft)] text-[var(--nt-accent)] flex items-center justify-center text-[10px] font-bold">
                              {(log.username || 'U')[0].toUpperCase()}
                            </div>
                          )}
                          <span className="font-medium text-[var(--nt-ink)] text-xs">
                            {log.username || '系统/匿名'}
                          </span>
                        </div>
                      </td>

                      {/* Action Badge */}
                      <td className="py-2 px-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium border ${meta.bg} ${meta.color} ${meta.border}`}
                        >
                          {meta.label}
                        </span>
                      </td>

                      {/* Target Doc */}
                      <td className="py-2 px-3.5 max-w-[200px] truncate">
                        {log.docId ? (
                          <div className="flex items-center gap-1.5" title={`Doc ID: ${log.docId}`}>
                            <FileText size={12} className="text-[var(--nt-subtle)] flex-shrink-0" />
                            <span className="truncate text-[var(--nt-ink)] font-medium">
                              {log.docTitle || log.docId.slice(0, 8) + '...'}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[var(--nt-subtle)] italic">空间级操作</span>
                        )}
                      </td>

                      {/* Client IP */}
                      <td className="py-2 px-3.5 font-mono text-[11px] text-[var(--nt-muted)] whitespace-nowrap">
                        {log.ipAddress ? (
                          <span className="px-1.5 py-0.5 bg-[var(--nt-surface)] rounded border border-[var(--nt-line)]">
                            {log.ipAddress}
                          </span>
                        ) : (
                          <span className="text-[var(--nt-subtle)]">-</span>
                        )}
                      </td>

                      {/* Details Button */}
                      <td className="py-2 px-3.5 text-right whitespace-nowrap">
                        {log.details ? (
                          <button
                            type="button"
                            onClick={() => setDetailModalLog(log)}
                            className="text-[var(--nt-accent)] hover:underline flex items-center gap-1 ml-auto text-[11px]"
                          >
                            <Code size={11} />
                            <span>查看</span>
                          </button>
                        ) : (
                          <span className="text-[var(--nt-subtle)] text-[11px]">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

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
                  操作详情：{detailModalLog ? ACTION_LABELS[detailModalLog.action]?.label || detailModalLog.action : ''}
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
