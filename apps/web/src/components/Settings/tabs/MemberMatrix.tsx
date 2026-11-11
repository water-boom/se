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
} from 'lucide-react';
import { UserRole, WorkspaceMemberDto } from '@syncnote/shared';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { apiClient } from '../../../services/apiClient';

export interface MemberMatrixProps {
  workspaceId?: string;
}

export const MemberMatrix: React.FC<MemberMatrixProps> = ({ workspaceId }) => {
  const activeWs = kbStore.getActiveWorkspace();
  const currentWsId = workspaceId || activeWs?.id || '';

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>(UserRole.EDITOR);
  const [members, setMembers] = useState<WorkspaceMemberDto[]>(() =>
    kbStore.getMembers(currentWsId),
  );
  const [loading, setLoading] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const currentUser = apiClient.getCurrentUser();
  const currentMember = members.find((m) => m.userId === currentUser?.id);
  const userRole = currentMember?.role || activeWs?.role || UserRole.VIEWER;

  const canManageMembers =
    userRole === UserRole.OWNER || userRole === UserRole.ADMIN;

  const loadMembers = () => {
    if (!currentWsId) return;
    setLoading(true);
    apiClient
      .listMembers(currentWsId)
      .then((list) => {
        setMembers(list);
        kbStore.setMembers(currentWsId, list);
      })
      .catch(() => {
        setMembers(kbStore.getMembers(currentWsId));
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

  const handleRemove = async (memberId: string, memberName: string) => {
    if (confirm(`确定要将成员 "${memberName}" 从当前工作空间移出吗？`)) {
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
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h3 className="text-base font-semibold text-[#37352f]">
          空间成员与权限矩阵 (RBAC)
        </h3>
        <p className="text-xs text-[#37352f]/60 mt-1">
          管理工作空间成员席位与基于角色的访问权限控制（所有者、管理员、可编辑与只读）。
        </p>
      </div>

      {successMsg && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded animate-in fade-in">
          <Check size={14} className="text-emerald-600 flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded animate-in fade-in">
          <AlertCircle size={14} className="text-red-500 flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Role Notice if Viewer/Editor */}
      {!canManageMembers && (
        <div className="flex items-center gap-2 px-3.5 py-2 bg-[#f7f6f3] border border-[#e9e7e4] text-[#37352f] text-xs rounded">
          <ShieldAlert size={14} className="text-[#2383e2] flex-shrink-0" />
          <span>
            您当前角色为 <strong>{userRole}</strong>，成员邀请与角色变更需管理员或所有者权限。
          </span>
        </div>
      )}

      {/* Invite Form */}
      {canManageMembers && (
        <form
          onSubmit={handleInvite}
          className="bg-[#f7f6f3] p-3.5 rounded border border-[#e9e7e4] space-y-3"
        >
          <div className="text-xs font-semibold text-[#37352f] flex items-center gap-1.5">
            <UserPlus size={14} className="text-[#37352f]" />
            <span>邀请新成员加入当前空间</span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Mail
                size={14}
                className="absolute left-3 top-2 text-[#37352f]/40 pointer-events-none"
              />
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="输入被邀请人账号邮箱 (如 colleague@syncnote.test)..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#e9e7e4] rounded outline-none focus:border-[#2383e2] text-[#37352f] placeholder-[#37352f]/40"
              />
            </div>

            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as UserRole)}
              className="px-2.5 py-1.5 text-xs bg-white border border-[#e9e7e4] rounded outline-none focus:border-[#2383e2] text-[#37352f] font-medium"
            >
              <option value={UserRole.ADMIN}>管理员 (Admin)</option>
              <option value={UserRole.EDITOR}>可编辑 (Editor)</option>
              <option value={UserRole.VIEWER}>仅只读 (Viewer)</option>
            </select>

            <button
              type="submit"
              disabled={inviting || !inviteEmail.trim()}
              className="flex items-center justify-center gap-1 px-3 py-1.5 bg-[#2383e2] text-white rounded text-xs font-medium hover:bg-[#1a73e8] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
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

      {/* Member List */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-xs font-semibold text-[#37352f]/70 uppercase tracking-wider flex items-center gap-1.5">
            <Users size={13} className="text-[#37352f]/50" />
            <span>现有空间成员 ({members.length})</span>
          </h4>
          {loading && (
            <div className="flex items-center gap-1 text-[11px] text-[#37352f]/40">
              <Loader2 size={12} className="animate-spin" />
              <span>同步中...</span>
            </div>
          )}
        </div>

        <div className="divide-y divide-[#e9e7e4] border border-[#e9e7e4] rounded overflow-hidden bg-white">
          {members.map((m) => {
            const isOwner = m.role === UserRole.OWNER;
            const isMe = currentUser && m.userId === currentUser.id;

            return (
              <div
                key={m.id}
                className="p-3 flex items-center justify-between text-xs hover:bg-[#efedea] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={
                      m.avatarUrl ||
                      `https://api.dicebear.com/7.x/avataaars/svg?seed=${m.username || 'user'}`
                    }
                    alt={m.username}
                    className="w-8 h-8 rounded-full object-cover border border-[#e9e7e4] bg-[#f7f6f3] flex-shrink-0"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src =
                        'https://api.dicebear.com/7.x/avataaars/svg?seed=fallback';
                    }}
                  />
                  <div className="min-w-0">
                    <div className="font-medium text-[#37352f] flex items-center gap-2">
                      <span className="truncate">{m.username}</span>
                      {isMe && (
                        <span className="px-1.5 py-0.2 bg-[#efedea] text-[#37352f] border border-[#e9e7e4] rounded text-[10px] font-medium">
                          我
                        </span>
                      )}
                      {isOwner && (
                        <span className="px-1.5 py-0.2 bg-amber-50 text-amber-700 border border-amber-200 rounded text-[10px] font-medium flex items-center gap-0.5">
                          <Crown size={10} className="text-amber-500" />
                          <span>空间所有者</span>
                        </span>
                      )}
                    </div>
                    <div className="text-[#37352f]/50 text-[11px] truncate">{m.email}</div>
                  </div>
                </div>

                <div className="flex items-center gap-2 ml-4 flex-shrink-0">
                  {isOwner ? (
                    <span className="px-2 py-0.5 text-[11px] font-medium text-[#37352f]/60 bg-[#f7f6f3] border border-[#e9e7e4] rounded">
                      最高所有者
                    </span>
                  ) : canManageMembers ? (
                    <select
                      value={m.role}
                      onChange={(e) =>
                        handleRoleChange(m.id, e.target.value as UserRole)
                      }
                      className="px-2 py-0.5 text-xs bg-white border border-[#e9e7e4] rounded outline-none focus:border-[#2383e2] text-[#37352f] font-medium"
                    >
                      <option value={UserRole.ADMIN}>管理员 (Admin)</option>
                      <option value={UserRole.EDITOR}>可编辑 (Editor)</option>
                      <option value={UserRole.VIEWER}>仅只读 (Viewer)</option>
                    </select>
                  ) : (
                    <span className="px-2 py-0.5 text-[11px] font-medium text-[#37352f]/70 bg-[#f7f6f3] border border-[#e9e7e4] rounded">
                      {m.role === UserRole.ADMIN
                        ? '管理员'
                        : m.role === UserRole.EDITOR
                        ? '可编辑'
                        : '仅只读'}
                    </span>
                  )}

                  {!isOwner && canManageMembers && (
                    <button
                      type="button"
                      onClick={() => handleRemove(m.id, m.username || m.email)}
                      className="p-1 hover:bg-[#efedea] rounded text-[#37352f]/40 hover:text-red-600 transition-colors"
                      title="移出工作空间"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
