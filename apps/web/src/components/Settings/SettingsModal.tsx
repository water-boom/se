import React, { useState, useEffect } from 'react';
import {
  X,
  User,
  Shield,
  Sliders,
  Users,
  Settings as SettingsIcon,
  Building,
  ScrollText,
  HardDrive,
} from 'lucide-react';
import { UserProfile, WorkspaceSummary } from '@syncnote/shared';
import { kbStore } from '../../services/knowledgeBaseStore';
import { ProfileSettings } from './tabs/ProfileSettings';
import { SecuritySettings } from './tabs/SecuritySettings';
import { WorkspaceGeneral } from './tabs/WorkspaceGeneral';
import { MemberMatrix } from './tabs/MemberMatrix';
import { AuditLogConsole } from './tabs/AuditLogConsole';
import { StorageQuotaView } from './tabs/StorageQuotaView';

export type SettingsTab = 'profile' | 'security' | 'general' | 'members' | 'audit' | 'storage';

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: SettingsTab;
  activeWorkspace?: WorkspaceSummary | null;
  onProfileUpdated?: (user: UserProfile) => void;
  onWorkspaceUpdated?: (ws: WorkspaceSummary) => void;
  onWorkspaceDeleted?: (wsId: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'general',
  activeWorkspace: propWorkspace,
  onProfileUpdated,
  onWorkspaceUpdated,
  onWorkspaceDeleted,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const activeWorkspace = propWorkspace || kbStore.getActiveWorkspace();

  // Reset tab to initialTab whenever modal opens
  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  // ESC key listener to close modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleWorkspaceDeleted = (wsId: string) => {
    if (onWorkspaceDeleted) {
      onWorkspaceDeleted(wsId);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4 animate-in fade-in duration-150 overscroll-contain"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="w-full max-w-4xl h-[640px] max-h-[90vh] bg-white rounded shadow-[0_8px_24px_rgba(15,15,15,0.12)] border border-[#dfe7e0] overflow-hidden flex flex-col md:flex-row select-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Sidebar Navigation */}
        <div role="tablist" aria-label="设置导航" className="sn-settings-nav w-full md:w-64 bg-[#f2f5f0] border-b md:border-b-0 md:border-r border-[#dfe7e0] flex flex-col justify-between flex-shrink-0">
          <div className="sn-settings-links p-4 space-y-6 overflow-y-auto">
            {/* Modal Title */}
            <div className="sn-settings-title flex items-center gap-2 px-2 pt-1 text-[#263c35]">
              <SettingsIcon size={16} className="text-[#748079]" aria-hidden="true" />
              <h2 id="settings-modal-title" className="font-semibold text-sm tracking-tight">系统与空间设置</h2>
            </div>

            {/* Domain 1: 个人账户域 */}
            <div className="sn-settings-group space-y-0.5">
              <div className="sn-settings-group-label px-2 text-[11px] font-semibold text-[#748079] uppercase tracking-wider mb-1">
                个人中心
              </div>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'profile'}
                onClick={() => setActiveTab('profile')}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors duration-150 ${
                  activeTab === 'profile'
                    ? 'bg-[#e5eee7] text-[#263c35] font-semibold'
                    : 'text-[#748079] hover:bg-[#e5eee7] hover:text-[#263c35]'
                }`}
              >
                <User size={14} />
                <span>个人基本资料</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('security')}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors duration-150 ${
                  activeTab === 'security'
                    ? 'bg-[#e5eee7] text-[#263c35] font-semibold'
                    : 'text-[#748079] hover:bg-[#e5eee7] hover:text-[#263c35]'
                }`}
              >
                <Shield size={14} />
                <span>安全凭证与密码</span>
              </button>
            </div>

            {/* Domain 2: 空间管理域 */}
            <div className="sn-settings-group space-y-0.5">
              <div className="sn-settings-group-label px-2 flex items-center justify-between text-[11px] font-semibold text-[#748079] uppercase tracking-wider mb-1">
                <span>空间管理</span>
                {activeWorkspace && (
                  <span className="text-[10px] text-[#9aa59d] font-mono lowercase truncate max-w-[80px]">
                    {activeWorkspace.slug}
                  </span>
                )}
              </div>

              {/* Active Workspace Mini Card */}
              {activeWorkspace && (
                <div className="sn-settings-workspace mx-1 mb-2 px-2.5 py-1.5 bg-white rounded border border-[#dfe7e0] flex items-center gap-2">
                  <div className="w-5 h-5 rounded bg-[#f2f5f0] border border-[#dfe7e0] flex items-center justify-center text-xs flex-shrink-0">
                    {activeWorkspace.icon || '🏢'}
                  </div>
                  <div className="truncate text-xs font-medium text-[#263c35]">
                    {activeWorkspace.name}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('general')}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors duration-150 ${
                  activeTab === 'general'
                    ? 'bg-[#e5eee7] text-[#263c35] font-semibold'
                    : 'text-[#748079] hover:bg-[#e5eee7] hover:text-[#263c35]'
                }`}
              >
                <Sliders size={14} />
                <span>通用属性与解散</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('members')}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors duration-150 ${
                  activeTab === 'members'
                    ? 'bg-[#e5eee7] text-[#263c35] font-semibold'
                    : 'text-[#748079] hover:bg-[#e5eee7] hover:text-[#263c35]'
                }`}
              >
                <Users size={14} />
                <span>成员与权限矩阵</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('audit')}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors duration-150 ${
                  activeTab === 'audit'
                    ? 'bg-[#e5eee7] text-[#263c35] font-semibold'
                    : 'text-[#748079] hover:bg-[#e5eee7] hover:text-[#263c35]'
                }`}
              >
                <ScrollText size={14} />
                <span>操作审计日志</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('storage')}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors duration-150 ${
                  activeTab === 'storage'
                    ? 'bg-[#e5eee7] text-[#263c35] font-semibold'
                    : 'text-[#748079] hover:bg-[#e5eee7] hover:text-[#263c35]'
                }`}
              >
                <HardDrive size={14} />
                <span>存储用量与附件</span>
              </button>
            </div>
          </div>

          {/* Footer inside sidebar */}
          <div className="sn-settings-footer p-3 border-t border-[#dfe7e0] text-[11px] text-[#748079] flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Building size={12} />
              <span>SyncNote 设置中心</span>
            </div>
            <kbd className="px-1.5 py-0.5 bg-white border border-[#dfe7e0] rounded text-[10px] text-[#748079] font-mono">
              ESC
            </kbd>
          </div>
        </div>

        {/* Right Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0 bg-white">
          {/* Header Bar */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-[#dfe7e0] flex-shrink-0">
            <div className="text-xs font-medium text-gray-400 flex items-center gap-1.5">
              <span>系统设置</span>
              <span>/</span>
              <span className="text-gray-700 font-semibold">
                {activeTab === 'profile'
                  ? '个人资料'
                  : activeTab === 'security'
                  ? '账户安全'
                  : activeTab === 'general'
                  ? '空间通用属性'
                  : activeTab === 'members'
                  ? '成员与权限'
                  : activeTab === 'audit'
                  ? '操作审计日志'
                  : '存储用量与附件'}
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#748079] hover:text-[#263c35] hover:bg-[#e5eee7] rounded transition-colors duration-150"
              title="关闭 (Esc)"
            >
              <X size={16} />
            </button>
          </div>

          {/* Tab Content (Scrollable) */}
          <div className="flex-1 p-6 md:p-8 overflow-y-auto select-text">
            {activeTab === 'profile' && (
              <ProfileSettings onProfileUpdated={onProfileUpdated} />
            )}

            {activeTab === 'security' && <SecuritySettings />}

            {activeTab === 'general' && (
              <WorkspaceGeneral
                workspace={activeWorkspace}
                onWorkspaceUpdated={onWorkspaceUpdated}
                onWorkspaceDeleted={handleWorkspaceDeleted}
              />
            )}

            {activeTab === 'members' && (
              <MemberMatrix workspaceId={activeWorkspace?.id} />
            )}

            {activeTab === 'audit' && (
              <AuditLogConsole workspaceId={activeWorkspace?.id} />
            )}

            {activeTab === 'storage' && (
              <StorageQuotaView workspaceId={activeWorkspace?.id} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
