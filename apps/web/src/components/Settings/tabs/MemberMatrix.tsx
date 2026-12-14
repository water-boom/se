import React, { useState, useEffect } from 'react';
import {
  Users,
  UserPlus,
  Trash2,
  Mail,
  ShieldAlert,
  Check,
  AlertCircle,
  Loader2,
  Crown,
  Search,
} from 'lucide-react';
import { UserRole, WorkspaceMemberDto } from '@syncnote/shared';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { apiClient } from '../../../services/apiClient';
import { ConfirmDialog } from '../../ui';

export interface MemberMatrixProps {
  workspaceId?: string;
}

export const MemberMatrix: React.FC<MemberMatrixProps> = ({ workspaceId }) => {
  const activeWs = kbStore.getActiveWorkspace();
  const currentWsId = workspaceId || activeWs?.id || '';

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>(UserRole.EDITOR);
  const [memberQuery, setMemberQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [members, setMembers] = useState<WorkspaceMemberDto[]>(() =>
    kbStore.getMembers(currentWsId),
  );
  const [loading, setLoading] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [transferringId, setTransferringId] = useState<string | null>(null);
  const [confirmTransferMember, setConfirmTransferMember] = useState<WorkspaceMemberDto | null>(null);
  const [confirmRemoveTarget, setConfirmRemoveTarget] = useState<{ id: string; name: string } | null>(null);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const currentUser = apiClient.getCurrentUser();
  const currentMember = members.find((m) => m.userId === currentUser?.id);
  const userRole = currentMember?.role || activeWs?.role || UserRole.VIEWER;

  const canManageMembers =
    userRole === UserRole.OWNER || userRole === UserRole.ADMIN;
  const normalizedMemberQuery = memberQuery.trim().toLowerCase();
  const filteredMembers = members.filter((m) => {
    if (roleFilter !== 'ALL' && m.role !== roleFilter) return false;
    if (!normalizedMemberQuery) return true;
    return (
      (m.username || '').toLowerCase().includes(normalizedMemberQuery) ||
      (m.email || '').toLowerCase().includes(normalizedMemberQuery)
    );
  });

  const loadMembers = () => {
    if (!currentWsId) return;
    if (kbStore.getIsDemoMode() || !apiClient.getToken()) {
      setMembers(kbStore.getMembers(currentWsId));
      setLoading(false);
      return;
    }
    setLoading(true);
    apiClient
      .listMembers(currentWsId)
      .then((list) => {
        setMembers(list);
        kbStore.setMembers(currentWsId, list);
      })
      .catch((err) => {
        setMembers(kbStore.getMembers(currentWsId));
        if (apiClient.getToken()) {
          setErrorMsg(`加载成员列表失败：${err instanceof Error ? err.message : '请稍后重试'}`);
        }
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadMembers();
  }, [currentWsId]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const email = inviteEmail.trim();
    if (!email) {
      setErrorMsg('请输入被邀请人邮箱');
      return;
    }

    if (!canManageMembers) {
      setErrorMsg('仅空间所有者与管理员具备邀请新成员权限');
      return;
    }

    setInviting(true);
    try {
      const newMember = await kbStore.inviteMember(email, inviteRole, currentWsId);
      setInviteEmail('');
      setMembers(kbStore.getMembers(currentWsId));
      setSuccessMsg(`已成功邀请 ${newMember.username || email} 加入空间`);
      setTimeout(() => setSuccessMsg(''), 4000);
      loadMembers();
    } catch (err: any) {
      setErrorMsg(err.message || '邀请成员失败，请稍后重试');
    } finally {
      setInviting(false);
    }
  };

  const handleRoleChange = async (memberId: string, newRole: UserRole) => {
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await kbStore.updateMemberRole(memberId, newRole, currentWsId);
      setMembers([...kbStore.getMembers(currentWsId)]);
      setSuccessMsg('成员权限角色已更新');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: any) {
      setErrorMsg(err.message || '修改成员角色失败');
      setMembers([...kbStore.getMembers(currentWsId)]);
    }
  };

  const handleRemove = (memberId: string, memberName: string) => {
    setConfirmRemoveTarget({ id: memberId, name: memberName });
  };

  const executeRemoveMember = async (memberId: string, memberName: string) => {
    setErrorMsg('');
    try {
      await kbStore.removeMember(memberId, currentWsId);
      setMembers(kbStore.getMembers(currentWsId));
      setSuccessMsg(`已将 ${memberName} 移出工作空间`);
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: any) {
      setErrorMsg(err.message || '移出成员失败');
      setMembers([...kbStore.getMembers(currentWsId)]);
    }
  };

  const handleTransferOwner = async (target: WorkspaceMemberDto) => {
    if (!currentWsId) return;
    setErrorMsg('');
    setSuccessMsg('');
    setTransferringId(target.userId);
    try {
      await apiClient.transferWorkspaceOwner(currentWsId, { targetUserId: target.userId });
      setConfirmTransferMember(null);
      setSuccessMsg(`已将空间所有者权限转让给 ${target.username}，您已转为管理员`);
      await kbStore.refreshWorkspaceData(currentWsId).catch(() => {});
      loadMembers();
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (err: any) {
      setErrorMsg(err.message || '转让所有者失败，请稍后重试');
    } finally {
      setTransferringId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h3 className="text-base font-semibold text-[var(--nt-ink)]">
          空间成员与权限矩阵 (RBAC)
        </h3>
        <p className="text-xs text-[var(--nt-muted)] mt-1">
          管理工作空间成员席位与基于角色的访问权限控制（所有者、管理员、可编辑与只读）。
        </p>
      </div>

      {successMsg && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs rounded-lg animate-in fade-in">
          <Check size={14} className="flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="flex items-center gap-2 px-3.5 py-2.5 bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs rounded-lg animate-in fade-in">
          <AlertCircle size={14} className="flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Role Notice if Viewer/Editor */}
      {!canManageMembers && (
        <div className="flex items-center gap-2 px-3.5 py-2 bg-[var(--nt-surface)] border border-[var(--nt-line)] text-[var(--nt-ink)] text-xs rounded-lg">
          <ShieldAlert size={14} className="text-[var(--nt-accent)] flex-shrink-0" />
          <span>
            您当前角色为 <strong>{userRole}</strong>，成员邀请与角色变更需管理员或所有者权限。
          </span>
        </div>
      )}

      {/* Invite Form */}
      {canManageMembers && (
        <form
          onSubmit={handleInvite}
          className="bg-[var(--nt-surface)] p-3.5 rounded-xl border border-[var(--nt-line)] space-y-3"
        >
          <div className="text-xs font-semibold text-[var(--nt-ink)] flex items-center gap-1.5">
            <UserPlus size={14} className="text-[var(--nt-accent)]" />
            <span>邀请新成员加入当前空间</span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <label htmlFor="member-invite-email" className="sr-only">
                被邀请成员邮箱
              </label>
              <Mail
                size={14}
                className="absolute left-3 top-2 text-[var(--nt-subtle)] pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="member-invite-email"
                type="email"
                required
                autoCorrect="off"
                spellCheck={false}
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="输入被邀请人账号邮箱 (如 colleague@noter.local)..."
                className="nt-input w-full pl-8 pr-3 py-1.5 text-xs"
              />
            </div>

            <label htmlFor="member-invite-role" className="sr-only">
              受邀成员初始角色
            </label>
            <select
              id="member-invite-role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as UserRole)}
              className="nt-input px-2.5 py-1.5 text-xs font-medium"
            >
              <option value={UserRole.ADMIN}>管理员 (Admin)</option>
              <option value={UserRole.EDITOR}>可编辑 (Editor)</option>
              <option value={UserRole.VIEWER}>仅只读 (Viewer)</option>
            </select>

            <button
              type="submit"
              disabled={inviting || !inviteEmail.trim()}
              className="flex items-center justify-center gap-1 px-3 py-1.5 bg-[var(--nt-accent-btn)] hover:bg-[var(--nt-accent-btn-hover)] text-white rounded-md text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              {inviting ? (
                <>
                  <Loader2 size={13} className="animate-spin" />
                  <span>邀请中...</span>
                </>
              ) : (
                <span>发送加入邀请</span>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Role Capability Summary */}
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--nt-line)] bg-[var(--nt-surface)] p-3 text-[11px] sm:grid-cols-4">
        <div>
          <span className="font-semibold text-amber-700 dark:text-amber-300">所有者 (Owner)</span>
          <p className="mt-0.5 text-[var(--nt-muted)]">空间设置、配额与删除、所有权转让</p>
        </div>
        <div>
          <span className="font-semibold text-[var(--nt-ink)]">管理员 (Admin)</span>
          <p className="mt-0.5 text-[var(--nt-muted)]">成员管理、审计日志、存储配额统计</p>
        </div>
        <div>
          <span className="font-semibold text-[var(--nt-ink)]">可编辑 (Editor)</span>
          <p className="mt-0.5 text-[var(--nt-muted)]">新建编辑文稿、标签管理、上传附件</p>
        </div>
        <div>
          <span className="font-semibold text-[var(--nt-ink)]">仅只读 (Viewer)</span>
          <p className="mt-0.5 text-[var(--nt-muted)]">阅读公开文档、发表评论与下载附件</p>
        </div>
      </div>

      {/* Member List */}
      <div>
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-[var(--nt-muted)] uppercase tracking-wider flex items-center gap-1.5">
            <Users size={13} className="text-[var(--nt-subtle)]" />
            <span>现有空间成员 ({members.length})</span>
          </h4>
          {loading && (
            <div className="flex items-center gap-1 text-[11px] text-[var(--nt-subtle)]">
              <Loader2 size={12} className="animate-spin" />
              <span>同步中...</span>
            </div>
          )}
        </div>

        {/* Search & Role Filter */}
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <label htmlFor="member-filter-search" className="sr-only">
              筛选成员姓名或邮箱
            </label>
            <Search
              size={13}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--nt-subtle)]"
              aria-hidden="true"
            />
            <input
              id="member-filter-search"
              type="search"
              autoCorrect="off"
              spellCheck={false}
              value={memberQuery}
              onChange={(e) => setMemberQuery(e.target.value)}
              placeholder="按姓名或邮箱检索成员..."
              className="nt-input w-full py-1.5 pl-8 pr-3 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="按成员角色筛选">
            {(
              [
                { value: 'ALL', label: `全部 (${members.length})` },
                { value: UserRole.OWNER, label: '所有者' },
                { value: UserRole.ADMIN, label: '管理员' },
                { value: UserRole.EDITOR, label: '可编辑' },
                { value: UserRole.VIEWER, label: '仅只读' },
              ] as const
            ).map((opt) => {
              const active = roleFilter === opt.value;
              const count =
                opt.value === 'ALL'
                  ? members.length
                  : members.filter((m) => m.role === opt.value).length;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setRoleFilter(opt.value)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-[var(--nt-line)] bg-[var(--nt-surface)] text-[var(--nt-muted)] hover:text-[var(--nt-ink)]'
                  }`}
                >
                  {opt.value === 'ALL' ? opt.label : `${opt.label} (${count})`}
                </button>
              );
            })}
          </div>
        </div>

        <div className="divide-y divide-[var(--nt-line)] border border-[var(--nt-line)] rounded-xl overflow-hidden bg-[var(--nt-canvas)]">
          {filteredMembers.map((m) => {
            const isOwner = m.role === UserRole.OWNER;
            const isMe = currentUser && m.userId === currentUser.id;

            return (
              <div
                key={m.id}
                className="p-3 flex items-center justify-between text-xs hover:bg-[var(--nt-hover)] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={
                      m.avatarUrl ||
                      '/avatars/blue.svg'
                    }
                    alt={m.username}
                    className="w-8 h-8 rounded-full object-cover border border-[var(--nt-line)] bg-[var(--nt-surface)] flex-shrink-0"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src =
                        '/avatars/blue.svg';
                    }}
                  />
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--nt-ink)] flex items-center gap-2">
                      <span className="truncate">{m.username}</span>
                      {isMe && (
                        <span className="px-1.5 py-0.2 bg-accent-soft text-accent border border-accent/30 rounded text-[10px] font-medium">
                          我
                        </span>
                      )}
                      {isOwner && (
                        <span className="px-1.5 py-0.2 bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35 rounded text-[10px] font-medium flex items-center gap-0.5 shrink-0">
                          <Crown size={10} className="shrink-0" />
                          <span>空间所有者</span>
                        </span>
                      )}
                    </div>
                    <div className="text-[var(--nt-muted)] text-[11px] truncate">{m.email}</div>
                  </div>
                </div>

                <div className="flex items-center gap-2 ml-4 flex-shrink-0">
                  {isOwner ? (
                    <span className="px-2 py-0.5 text-[11px] font-medium text-[var(--nt-muted)] bg-[var(--nt-surface)] border border-[var(--nt-line)] rounded">
                      最高所有者
                    </span>
                  ) : canManageMembers ? (
                    <select
                      aria-label={`设置 ${m.username || m.email} 的空间角色`}
                      value={m.role}
                      onChange={(e) =>
                        handleRoleChange(m.id, e.target.value as UserRole)
                      }
                      className="nt-input px-2 py-0.5 text-xs font-medium"
                    >
                      <option value={UserRole.ADMIN}>管理员 (Admin)</option>
                      <option value={UserRole.EDITOR}>可编辑 (Editor)</option>
                      <option value={UserRole.VIEWER}>仅只读 (Viewer)</option>
                    </select>
                  ) : (
                    <span className="px-2 py-0.5 text-[11px] font-medium text-[var(--nt-muted)] bg-[var(--nt-surface)] border border-[var(--nt-line)] rounded">
                      {m.role === UserRole.ADMIN
                        ? '管理员'
                        : m.role === UserRole.EDITOR
                        ? '可编辑'
                        : '仅只读'}
                    </span>
                  )}

                  {!isOwner && userRole === UserRole.OWNER && (
                    <button
                      type="button"
                      onClick={() => setConfirmTransferMember(m)}
                      disabled={transferringId === m.userId}
                      className="px-2 py-0.5 text-[11px] rounded border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 transition-colors flex items-center gap-1"
                      title="将当前空间所有权转让给该成员"
                    >
                      <Crown size={11} />
                      <span>转让所有权</span>
                    </button>
                  )}

                  {!isOwner && canManageMembers && (
                    <button
                      type="button"
                      onClick={() => handleRemove(m.id, m.username || m.email)}
                      className="p-1 hover:bg-rose-500/15 rounded text-[var(--nt-subtle)] hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                      aria-label={`移出成员 ${m.username || m.email}`}
                      title="移出工作空间"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {filteredMembers.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-6 text-center text-xs text-[var(--nt-muted)]">
              <span>未找到匹配的团队成员</span>
              {(memberQuery || roleFilter !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setMemberQuery('');
                    setRoleFilter('ALL');
                  }}
                  className="text-[11px] font-medium text-accent hover:underline"
                >
                  清除筛选条件
                </button>
              )}
            </div>
          )}
        </div>

        {confirmTransferMember && (
          <div className="mt-3 p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs space-y-2">
            <div className="font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
              <Crown size={14} className="shrink-0" />
              <span>确认转让空间所有权给 {confirmTransferMember.username}？</span>
            </div>
            <p className="text-[11px] text-[var(--nt-ink)] leading-relaxed">
              转让后，{confirmTransferMember.username} 将成为新的空间所有者（OWNER），您会自动降级为管理员（ADMIN）。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmTransferMember(null)}
                className="px-2.5 py-1 rounded text-[var(--nt-muted)] hover:bg-[var(--nt-hover)]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={Boolean(transferringId)}
                onClick={() => void handleTransferOwner(confirmTransferMember)}
                className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-medium disabled:opacity-50"
              >
                {transferringId ? '转让中...' : '确认转让'}
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmRemoveTarget)}
        onOpenChange={(open) => {
          if (!open) setConfirmRemoveTarget(null);
        }}
        title="移出空间成员"
        description={`确定要将成员 "${confirmRemoveTarget?.name || ''}" 从当前工作空间移出吗？移出后其活跃协同连接将被断开。`}
        confirmText="确认移出"
        onConfirm={async () => {
          if (confirmRemoveTarget) {
            await executeRemoveMember(confirmRemoveTarget.id, confirmRemoveTarget.name);
          }
        }}
      />
    </div>
  );
};
