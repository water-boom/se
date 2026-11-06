import React, { useState, useEffect } from 'react';
import { X, Users, UserPlus, Trash2, Mail } from 'lucide-react';
import { UserRole, WorkspaceMemberDto } from '@syncnote/shared';
import { kbStore } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';

export interface MembersModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const MembersModal: React.FC<MembersModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>(UserRole.EDITOR);
  const [members, setMembers] = useState<WorkspaceMemberDto[]>(() => kbStore.getMembers());

  useEffect(() => {
    if (isOpen) {
      const activeWs = kbStore.getActiveWorkspace();
      if (activeWs?.id) {
        apiClient.listMembers(activeWs.id).then((list) => {
          setMembers(list);
        }).catch(() => {
          setMembers(kbStore.getMembers());
        });
      } else {
        setMembers(kbStore.getMembers());
      }
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const refresh = () => setMembers(kbStore.getMembers());

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    kbStore.inviteMember(inviteEmail.trim(), inviteRole);
    setInviteEmail('');
    refresh();
  };

  const handleRoleChange = (memberId: string, newRole: UserRole) => {
    kbStore.updateMemberRole(memberId, newRole);
    refresh();
  };

  const handleRemove = (memberId: string) => {
    if (confirm('确定要将该成员从当前工作空间移除吗？')) {
      kbStore.removeMember(memberId);
      refresh();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className="w-full max-w-lg bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <Users size={18} className="text-blue-600" />
            <h2 className="text-base font-semibold text-gray-900">工作空间成员与权限 (RBAC)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-gray-100 rounded text-gray-400 hover:text-gray-600"
          >
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5 overflow-y-auto max-h-[calc(85vh-120px)]">
          {/* Invite Form */}
          <form onSubmit={handleInvite} className="bg-gray-50/70 p-4 rounded-lg border border-gray-200 space-y-3">
            <div className="text-xs font-semibold text-gray-700 flex items-center gap-1.5">
              <UserPlus size={14} className="text-blue-600" />
              <span>邀请新成员加入空间</span>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Mail size={14} className="absolute left-2.5 top-2.5 text-gray-400" />
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="输入被邀请人邮箱..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-gray-300 rounded-md outline-none focus:border-blue-500"
                />
              </div>

              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as UserRole)}
                className="px-2.5 py-1.5 text-xs bg-white border border-gray-300 rounded-md outline-none focus:border-blue-500"
              >
                <option value={UserRole.ADMIN}>管理员 (Admin)</option>
                <option value={UserRole.EDITOR}>可编辑 (Editor)</option>
                <option value={UserRole.VIEWER}>仅只读 (Viewer)</option>
              </select>

              <button
                type="submit"
                className="px-4 py-1.5 bg-blue-600 text-white rounded-md text-xs font-medium hover:bg-blue-700 transition-colors shadow-xs"
              >
                发送邀请
              </button>
            </div>
          </form>

          {/* Members List */}
          <div>
            <h3 className="text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2">
              空间现有成员 ({members.length})
            </h3>

            <div className="divide-y divide-gray-100 border border-gray-200 rounded-lg overflow-hidden bg-white">
              {members.map((m) => {
                const isOwner = m.role === UserRole.OWNER;
                return (
                  <div key={m.id} className="p-3 flex items-center justify-between text-xs hover:bg-gray-50">
                    <div className="flex items-center gap-3">
                      <img
                        src={m.avatarUrl || 'https://api.dicebear.com/7.x/avataaars/svg?seed=user'}
                        alt={m.username}
                        className="w-8 h-8 rounded-full object-cover"
                      />
                      <div>
                        <div className="font-medium text-gray-900 flex items-center gap-1.5">
                          <span>{m.username}</span>
                          {isOwner && (
                            <span className="px-1.5 py-0.2 bg-amber-50 text-amber-700 border border-amber-200 rounded text-[10px] font-bold">
                              空间所有者
                            </span>
                          )}
                        </div>
                        <div className="text-gray-400 text-[11px]">{m.email}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isOwner ? (
                        <span className="px-2 py-1 text-[11px] font-semibold text-gray-500">
                          最高所有者
                        </span>
                      ) : (
                        <select
                          value={m.role}
                          onChange={(e) => handleRoleChange(m.id, e.target.value as UserRole)}
                          className="px-2 py-1 text-xs bg-white border border-gray-200 rounded-md outline-none focus:border-blue-500 text-gray-700"
                        >
                          <option value={UserRole.ADMIN}>管理员 (Admin)</option>
                          <option value={UserRole.EDITOR}>可编辑 (Editor)</option>
                          <option value={UserRole.VIEWER}>仅只读 (Viewer)</option>
                        </select>
                      )}

                      {!isOwner && (
                        <button
                          type="button"
                          onClick={() => handleRemove(m.id)}
                          className="p-1 hover:bg-red-50 rounded text-gray-400 hover:text-red-600 transition-colors"
                          title="移出工作空间"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-gray-100 bg-gray-50 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs text-gray-600 hover:bg-gray-200 rounded-md transition-colors"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
