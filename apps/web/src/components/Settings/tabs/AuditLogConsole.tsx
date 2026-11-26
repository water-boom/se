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
  AlertCircle,
  Code,
  X,
} from 'lucide-react';
import { AuditLogDto } from '@syncnote/shared';
import { kbStore } from '../../../services/knowledgeBaseStore';

interface AuditLogConsoleProps {
  workspaceId?: string;
}

const ACTION_LABELS: Record<string, { label: string; color: string; bg: string; border: string }> = {
  USER_REGISTER: { label: '用户注册', color: 'text-indigo-700', bg: 'bg-indigo-50', border: 'border-indigo-200' },
  USER_LOGIN: { label: '用户登录', color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200' },
  WORKSPACE_CREATE: { label: '创建空间', color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200' },
  DOC_CREATE: { label: '新建文档', color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200' },
  DOC_TITLE_UPDATE: { label: '重命名', color: 'text-sky-700', bg: 'bg-sky-50', border: 'border-sky-200' },
  DOC_MOVE: { label: '移动位置', color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200' },
  DOC_LOCK: { label: '独占加锁', color: 'text-orange-700', bg: 'bg-orange-50', border: 'border-orange-200' },
  DOC_UNLOCK: { label: '释放锁', color: 'text-gray-700', bg: 'bg-gray-100', border: 'border-gray-200' },
  DOC_FORCE_UNLOCK: { label: '强制解锁', color: 'text-rose-700', bg: 'bg-rose-50', border: 'border-rose-200' },
  DOC_TRASH: { label: '移入回收站', color: 'text-rose-700', bg: 'bg-rose-50', border: 'border-rose-200' },
  DOC_RESTORE: { label: '恢复文档', color: 'text-teal-700', bg: 'bg-teal-50', border: 'border-teal-200' },
  DOC_PURGE: { label: '彻底粉碎', color: 'text-red-700', bg: 'bg-red-50', border: 'border-red-200' },
  VERSION_CREATE: { label: '生成快照', color: 'text-purple-700', bg: 'bg-purple-50', border: 'border-purple-200' },
  VERSION_RESTORE: { label: '回滚版本', color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200' },
  ACL_CHANGE: { label: '变更权限', color: 'text-violet-700', bg: 'bg-violet-50', border: 'border-violet-200' },
  SHARE_CREATE: { label: '开启分享', color: 'text-cyan-700', bg: 'bg-cyan-50', border: 'border-cyan-200' },
  SHARE_REVOKE: { label: '吊销分享', color: 'text-slate-700', bg: 'bg-slate-100', border: 'border-slate-200' },
  ATTACHMENT_UPLOAD: { label: '上传附件', color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200' },
  ATTACHMENT_DELETE: { label: '删除附件', color: 'text-red-700', bg: 'bg-red-50', border: 'border-red-200' },
};

export const AuditLogConsole: React.FC<AuditLogConsoleProps> = ({ workspaceId }) => {
  const currentWsId = workspaceId || kbStore.getActiveWorkspace()?.id;
  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedAction, setSelectedAction] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [hasMore, setHasMore] = useState(false);
  const [detailModalLog, setDetailModalLog] = useState<AuditLogDto | null>(null);

  const fetchLogs = useCallback(
    async (currentPage: number, actionFilter: string) => {
      if (!currentWsId) return;
      setLoading(true);
      try {
        const offset = (currentPage - 1) * pageSize;
        const actionParam = actionFilter === 'ALL' ? undefined : actionFilter;
        const result = await kbStore.getAuditLogs(currentWsId, {
          action: actionParam,
          limit: pageSize + 1,
          offset,
        });

        if (result.length > pageSize) {
          setHasMore(true);
          setLogs(result.slice(0, pageSize));
        } else {
          setHasMore(false);
          setLogs(result);
        }
      } catch (err) {
        console.error('Failed to load audit logs:', err);
      } finally {
        setLoading(false);
      }
    },
    [currentWsId, pageSize],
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
    link.download = `syncnote_audit_logs_${new Date().toISOString().slice(0, 10)}.csv`;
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
              value={selectedAction}
              onChange={(e) => setSelectedAction(e.target.value)}
              className="nt-input pl-8 pr-7 py-1 text-xs hover:bg-[var(--nt-hover)] cursor-pointer appearance-none"
            >
              <option value="ALL">全部操作类型</option>
              <option value="DOC_CREATE">新建文档 (DOC_CREATE)</option>
              <option value="DOC_TITLE_UPDATE">重命名 (DOC_TITLE_UPDATE)</option>
              <option value="DOC_MOVE">移动位置 (DOC_MOVE)</option>
              <option value="DOC_LOCK">独占加锁 (DOC_LOCK)</option>
              <option value="DOC_UNLOCK">释放加锁 (DOC_UNLOCK)</option>
              <option value="DOC_TRASH">移入回收站 (DOC_TRASH)</option>
              <option value="DOC_RESTORE">恢复文档 (DOC_RESTORE)</option>
              <option value="DOC_PURGE">彻底粉碎 (DOC_PURGE)</option>
              <option value="VERSION_CREATE">生成快照 (VERSION_CREATE)</option>
              <option value="VERSION_RESTORE">回滚版本 (VERSION_RESTORE)</option>
              <option value="ACL_CHANGE">变更权限 (ACL_CHANGE)</option>
              <option value="SHARE_CREATE">开启外链 (SHARE_CREATE)</option>
              <option value="ATTACHMENT_UPLOAD">上传附件 (ATTACHMENT_UPLOAD)</option>
              <option value="ATTACHMENT_DELETE">删除附件 (ATTACHMENT_DELETE)</option>
            </select>
          </div>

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
          >
            <RefreshCw size={13} className={loading ? 'animate-spin text-[var(--nt-accent)]' : ''} />
          </button>
        </div>
      </div>

      {/* Main Table */}
      <div className="bg-[var(--nt-canvas)] border border-[var(--nt-line)] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--nt-surface)] border-b border-[var(--nt-line)] text-[var(--nt-muted)] font-medium select-none">
              <tr>
                <th className="py-2.5 px-3.5">时间</th>
                <th className="py-2.5 px-3.5">操作者</th>
                <th className="py-2.5 px-3.5">事件类型</th>
                <th className="py-2.5 px-3.5">目标资源 / 页面</th>
                <th className="py-2.5 px-3.5">IP 地址</th>
                <th className="py-2.5 px-3.5 text-right">详情</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nt-line)] text-[var(--nt-ink)]">
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-[var(--nt-subtle)]">
                    <RefreshCw size={18} className="animate-spin mx-auto mb-2 text-[var(--nt-accent)]" />
                    正在拉取空间审计流水...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-[var(--nt-subtle)]">
                    <AlertCircle size={18} className="mx-auto mb-2 text-[var(--nt-subtle)]" />
                    当前筛选条件下暂无审计操作流水
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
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
                })
              )}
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
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              onClick={handleNextPage}
              disabled={!hasMore || loading}
              className="p-1 rounded border border-[var(--nt-line)] bg-[var(--nt-canvas)] hover:bg-[var(--nt-hover)] text-[var(--nt-ink)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              title="下一页"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* JSON Details Modal */}
      {detailModalLog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-in fade-in duration-100"
          onClick={() => setDetailModalLog(null)}
        >
          <div
            className="nt-popover w-full max-w-lg rounded-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--nt-line)] bg-[var(--nt-surface)]">
              <div className="flex items-center gap-2">
                <Code size={15} className="text-[var(--nt-accent)]" />
                <span className="font-semibold text-xs text-[var(--nt-ink)]">
                  操作详情：{detailModalLog.action}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDetailModalLog(null)}
                className="nt-icon-btn p-1"
              >
                <X size={15} />
              </button>
            </div>
            <div className="p-4 bg-[#141418] text-zinc-100 text-xs font-mono max-h-[360px] overflow-auto">
              <pre>{JSON.stringify(detailModalLog.details, null, 2)}</pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
