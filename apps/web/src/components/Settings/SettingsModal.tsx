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
  Tag,
} from 'lucide-react';
import { UserProfile, UserRole, WorkspaceSummary } from '@syncnote/shared';
import { kbStore } from '../../services/knowledgeBaseStore';
import { ProfileSettings } from './tabs/ProfileSettings';
import { SecuritySettings } from './tabs/SecuritySettings';
import { WorkspaceGeneral } from './tabs/WorkspaceGeneral';
import { MemberMatrix } from './tabs/MemberMatrix';
import { AuditLogConsole } from './tabs/AuditLogConsole';
import { TagSettings } from './tabs/TagSettings';
import { StorageQuotaView } from './tabs/StorageQuotaView';
import { DocEmblemIcon } from '../Editor/emblems';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Button,
  Kbd,
  ScrollArea,
  Tabs,
  TabsList,
  TabsTrigger,
} from '../ui';
import { cn } from '../../lib/utils';

export type SettingsTab = 'profile' | 'security' | 'general' | 'members' | 'audit' | 'storage' | 'tags';

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: SettingsTab;
  activeWorkspace?: WorkspaceSummary | null;
  onProfileUpdated?: (user: UserProfile) => void;
  onWorkspaceUpdated?: (ws: WorkspaceSummary) => void;
  onWorkspaceDeleted?: (wsId: string) => void;
  onSelectDoc?: (docId: string) => void;
}

const TAB_LABELS: Record<SettingsTab, string> = {
  profile: '个人资料',
  security: '账户安全',
  general: '空间通用属性',
  members: '成员与权限',
  audit: '操作审计日志',
  storage: '存储用量与附件',
  tags: '标签管理',
};

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'general',
  activeWorkspace: propWorkspace,
  onProfileUpdated,
  onWorkspaceUpdated,
  onWorkspaceDeleted,
  onSelectDoc,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const activeWorkspace = propWorkspace || kbStore.getActiveWorkspace();
  const role = activeWorkspace?.role;
  const canAdmin = role === UserRole.ADMIN || role === UserRole.OWNER;
  const canEdit = canAdmin || role === UserRole.EDITOR;
  const resolvedTab =
    (!canAdmin && activeTab === 'audit') || (!canEdit && activeTab === 'tags')
      ? 'general'
      : activeTab;
  const resolvedTabLabel =
    resolvedTab === 'storage' && !canAdmin ? '空间文件资料库' : TAB_LABELS[resolvedTab];

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const handleWorkspaceDeleted = (wsId: string) => {
    onWorkspaceDeleted?.(wsId);
    onClose();
  };

  const navItemClass = (isActive: boolean) =>
    cn(
      'flex w-full items-center justify-start gap-2.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
      isActive
        ? 'bg-accent-soft font-semibold text-accent'
        : 'text-ink-muted hover:bg-hover hover:text-ink',
    );

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[88vh] max-h-[90vh] max-w-4xl flex-col overflow-hidden p-0 md:h-[640px] md:flex-row">
        <DialogDescription className="sr-only">
          配置个人资料、账户安全、工作空间属性、成员权限、操作审计与存储配额
        </DialogDescription>
        <Tabs
          value={resolvedTab}
          onValueChange={(v) => setActiveTab(v as SettingsTab)}
          orientation="vertical"
          className="flex h-full min-h-0 w-full flex-col md:flex-row"
        >
          {/* Left Vertical Navigation Rail */}
          <div className="flex max-h-[210px] w-full shrink-0 flex-col justify-between border-b border-line bg-sidebar md:max-h-none md:w-64 md:border-b-0 md:border-r select-none">
            <ScrollArea className="flex-1 min-h-0">
              <div className="space-y-6 p-4">
                <div className="flex items-center gap-2 px-2 pt-1 text-ink">
                  <SettingsIcon size={15} className="text-accent" aria-hidden="true" />
                  <DialogTitle className="text-sm font-semibold tracking-tight">
                    系统与空间设置
                  </DialogTitle>
                </div>

                <TabsList className="flex h-auto w-full flex-col items-stretch gap-5 border-none bg-transparent p-0">
                  {/* Personal Center */}
                  <div className="space-y-1">
                    <div className="px-2 text-[10.5px] font-semibold uppercase tracking-wider text-ink-subtle">
                      个人中心
                    </div>
                    <TabsTrigger value="profile" className={navItemClass(activeTab === 'profile')}>
                      <User size={14} />
                      <span>个人基本资料</span>
                    </TabsTrigger>
                    <TabsTrigger value="security" className={navItemClass(activeTab === 'security')}>
                      <Shield size={14} />
                      <span>安全凭证与密码</span>
                    </TabsTrigger>
                  </div>

                  {/* Workspace Domain */}
                  <div className="space-y-1">
                    <div className="px-2 text-[10.5px] font-semibold uppercase tracking-wider text-ink-subtle">
                      空间管理
                    </div>

                    {activeWorkspace && (
                      <div className="mx-1 mb-2 rounded-lg border border-line bg-canvas px-2.5 py-2">
                        <div className="flex items-center gap-2">
                          <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-line bg-surface text-ink-muted">
                            <DocEmblemIcon icon={activeWorkspace.icon} size={12} />
                          </div>
                          <span className="truncate text-xs font-medium text-ink">
                            {activeWorkspace.name}
                          </span>
                        </div>
                        <div className="mt-1 truncate pl-7 font-mono-tabular text-[10px] text-ink-subtle">
                          {activeWorkspace.slug}
                        </div>
                      </div>
                    )}

                    <TabsTrigger value="general" className={navItemClass(activeTab === 'general')}>
                      <Sliders size={14} />
                      <span>空间设置</span>
                    </TabsTrigger>
                    <TabsTrigger value="members" className={navItemClass(activeTab === 'members')}>
                      <Users size={14} />
                      <span>成员与权限矩阵</span>
                    </TabsTrigger>
                    {canEdit && <TabsTrigger value="tags" className={navItemClass(resolvedTab === 'tags')}>
                      <Tag size={14} /><span>标签管理</span>
                    </TabsTrigger>}
                    {canAdmin && <TabsTrigger value="audit" className={navItemClass(activeTab === 'audit')}>
                      <ScrollText size={14} />
                      <span>操作审计日志</span>
                    </TabsTrigger>}
                    <TabsTrigger value="storage" className={navItemClass(activeTab === 'storage')}>
                      <HardDrive size={14} />
                      <span>{canAdmin ? '存储用量与附件' : '空间文件资料库'}</span>
                    </TabsTrigger>
                  </div>
                </TabsList>
              </div>
            </ScrollArea>

            <div className="hidden md:flex items-center justify-between border-t border-line px-4 py-3 text-[11px] text-ink-subtle">
              <span className="flex items-center gap-1.5">
                <Building size={12} />
                <span>Noter 设置中心</span>
              </span>
              <Kbd>ESC</Kbd>
            </div>
          </div>

          {/* Right Main Content Pane */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
            <div className="flex shrink-0 items-center justify-between border-b border-line px-6 py-4">
              <div className="flex items-center gap-1.5 text-xs font-medium text-ink-subtle">
                <span>系统设置</span>
                <span>/</span>
                <span className="font-semibold text-ink">{resolvedTabLabel}</span>
              </div>
              <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="关闭设置弹窗">
                <X size={15} />
              </Button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="p-6 pb-10">
                {resolvedTab === 'profile' && <ProfileSettings onProfileUpdated={onProfileUpdated} />}
                {resolvedTab === 'security' && <SecuritySettings />}
                {resolvedTab === 'general' && (
                  <WorkspaceGeneral
                    workspace={activeWorkspace}
                    onWorkspaceUpdated={onWorkspaceUpdated}
                    onWorkspaceDeleted={handleWorkspaceDeleted}
                  />
                )}
                {resolvedTab === 'members' && <MemberMatrix workspaceId={activeWorkspace?.id} />}
                {resolvedTab === 'tags' && <TagSettings key={activeWorkspace?.id} />}
                {resolvedTab === 'audit' && <AuditLogConsole workspaceId={activeWorkspace?.id} />}
                {resolvedTab === 'storage' && (
                  <StorageQuotaView
                    workspaceId={activeWorkspace?.id}
                    canViewStats={canAdmin}
                    canEditFiles={canEdit}
                    onSelectDoc={(docId) => {
                      onSelectDoc?.(docId);
                      onClose();
                    }}
                  />
                )}
              </div>
            </div>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
};
