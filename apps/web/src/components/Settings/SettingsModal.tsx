import { useEffect, useRef, useState } from 'react';
import {
  Building2, HardDrive, ScrollText, Settings2, ShieldCheck, Tag, UserRound, Users, X,
} from 'lucide-react';
import { UserRole, type UserProfile, type WorkspaceSummary } from '@syncnote/shared';
import { kbStore } from '../../services/knowledgeBaseStore';
import { useNarrowLayout } from '../Layout/workspaceChrome';
import { DocEmblemIcon } from '../Editor/emblems';
import {
  Button, Dialog, DialogContent, DialogDescription, DialogTitle,
  Tabs, TabsContent, TabsList, TabsTrigger,
} from '../ui';
import { ProfileSettings } from './tabs/ProfileSettings';
import { SecuritySettings } from './tabs/SecuritySettings';
import { WorkspaceGeneral } from './tabs/WorkspaceGeneral';
import { MemberMatrix } from './tabs/MemberMatrix';
import { AuditLogConsole } from './tabs/AuditLogConsole';
import { TagSettings } from './tabs/TagSettings';
import { StorageQuotaView } from './tabs/StorageQuotaView';

const TAB_LABELS = {
  profile: '个人资料',
  security: '密码与安全',
  general: '空间设置',
  members: '成员与权限',
  audit: '操作审计',
  storage: '存储与附件',
  tags: '空间标签',
} as const;

export type SettingsTab = keyof typeof TAB_LABELS;

export function parseSettingsTab(value: string | null): SettingsTab {
  return value && Object.prototype.hasOwnProperty.call(TAB_LABELS, value)
    ? (value as SettingsTab)
    : 'general';
}

export function getSettingsTabs(workspace: WorkspaceSummary | null, isDemoMode = false): SettingsTab[] {
  const personal: SettingsTab[] = ['profile', 'security'];
  if (!workspace) return personal;
  const role = workspace.role;
  const canAdmin = role === UserRole.ADMIN || role === UserRole.OWNER;
  const canEdit = canAdmin || role === UserRole.EDITOR;
  return [
    ...personal, 'general', 'members',
    ...(canEdit ? ['tags' as const] : []),
    'storage',
    ...(canAdmin && !isDemoMode ? ['audit' as const] : []),
  ];
}

const TAB_ICONS = {
  profile: UserRound, security: ShieldCheck, general: Building2, members: Users,
  tags: Tag, storage: HardDrive, audit: ScrollText,
} satisfies Record<SettingsTab, typeof Tag>;

const ROLE_LABELS: Record<UserRole, string> = {
  OWNER: '所有者',
  ADMIN: '管理员',
  EDITOR: '可编辑',
  VIEWER: '只读成员',
};

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: SettingsTab;
  focusQuota?: boolean;
  activeWorkspace?: WorkspaceSummary | null;
  onProfileUpdated?: (user: UserProfile) => void;
  onWorkspaceUpdated?: (ws: WorkspaceSummary) => void;
  onWorkspaceDeleted?: (wsId: string) => void;
  onMembershipChanged?: () => void;
  onSelectDoc?: (docId: string) => void;
}

export function SettingsModal({
  isOpen, onClose, initialTab = 'general', focusQuota, activeWorkspace: propWorkspace,
  onProfileUpdated, onWorkspaceUpdated, onWorkspaceDeleted, onMembershipChanged, onSelectDoc,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const narrow = useNarrowLayout();
  const navRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const workspace = propWorkspace === undefined ? kbStore.getActiveWorkspace() : propWorkspace;
  const role = workspace?.role;
  const canAdmin = role === UserRole.ADMIN || role === UserRole.OWNER;
  const canEdit = canAdmin || role === UserRole.EDITOR;
  const tabs = getSettingsTabs(workspace, kbStore.getIsDemoMode());
  const selected = tabs.includes(activeTab) ? activeTab : workspace ? 'general' : 'profile';

  useEffect(() => {
    if (isOpen) setActiveTab(initialTab);
  }, [isOpen, initialTab]);
  useEffect(() => {
    if (!isOpen) return;
    if (panelRef.current) panelRef.current.scrollTop = 0;
    if (narrow) {
      navRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
      });
    }
  }, [isOpen, selected, narrow]);

  const item = (tab: SettingsTab) => {
    const Icon = TAB_ICONS[tab];
    return (
      <TabsTrigger
        key={tab}
        value={tab}
        className="h-10 min-w-max justify-start gap-2 px-3 text-[13px] data-[state=active]:font-semibold md:h-9 md:w-full md:min-w-0"
      >
        <Icon size={15} aria-hidden="true" />
        {tab === 'storage' && !canAdmin ? '空间文件' : TAB_LABELS[tab]}
      </TabsTrigger>
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[min(690px,94dvh)] w-[calc(100vw-1rem)] max-w-[940px] flex-col overflow-hidden p-0 sm:w-[calc(100vw-3rem)]">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-4 sm:px-5">
          <Settings2 size={17} aria-hidden="true" className="shrink-0 text-accent" />
          <DialogTitle className="shrink-0 text-base font-semibold">设置</DialogTitle>
          <DialogDescription className="sr-only">管理个人账户和当前工作空间。</DialogDescription>
          {workspace && (
            <span title={workspace.name} className="ml-1 min-w-0 flex-1 truncate border-l border-line pl-3 text-xs text-ink-muted">
              {workspace.name}
            </span>
          )}
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭设置弹窗" className="ml-auto shrink-0">
            <X size={17} aria-hidden="true" />
          </Button>
        </header>
        <Tabs
          value={selected}
          onValueChange={(value) => setActiveTab(parseSettingsTab(value))}
          orientation={narrow ? 'horizontal' : 'vertical'}
          className="flex min-h-0 min-w-0 flex-1 flex-col md:flex-row"
        >
          <div className="shrink-0 border-b border-line bg-sidebar md:w-[202px] md:overflow-y-auto md:border-b-0 md:border-r">
            {workspace && (
              <div className="mx-3 mt-3 hidden min-w-0 items-center gap-2 border-b border-line px-1 pb-3 md:flex">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-accent-soft text-accent">
                  <DocEmblemIcon icon={workspace.icon} size={16} />
                </span>
                <div className="min-w-0 text-xs">
                  <div className="truncate font-medium text-ink" title={workspace.name}>{workspace.name}</div>
                  <div className="mt-0.5 text-ink-muted">{role && ROLE_LABELS[role]}</div>
                </div>
              </div>
            )}
            <TabsList
              ref={navRef}
              aria-label="设置分区"
              className="flex h-auto min-w-0 max-w-full gap-1 overflow-x-auto overscroll-x-contain rounded-none border-0 bg-transparent px-2 py-1.5 md:w-full md:flex-col md:items-stretch md:overflow-visible md:p-3"
            >
              <span aria-hidden="true" className="hidden px-2 py-1 text-xs font-medium text-ink-muted md:block">账户</span>
              {tabs.slice(0, 2).map(item)}
              {workspace && (
                <>
                  <span aria-hidden="true" className="hidden px-2 pb-1 pt-3 text-xs font-medium text-ink-muted md:block">当前空间</span>
                  {tabs.slice(2).map(item)}
                </>
              )}
            </TabsList>
          </div>
          <div ref={panelRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain bg-canvas">
            <TabsContent value={selected} className="mx-auto min-w-0 max-w-[780px] p-4 pb-8 sm:p-6 sm:pb-10">
              {selected === 'profile' && <ProfileSettings onProfileUpdated={onProfileUpdated} />}
              {selected === 'security' && <SecuritySettings />}
              {selected === 'general' && (
                <WorkspaceGeneral
                  key={workspace?.id}
                  workspace={workspace}
                  focusQuota={focusQuota}
                  onWorkspaceUpdated={onWorkspaceUpdated}
                  onWorkspaceDeleted={(id) => { onWorkspaceDeleted?.(id); onClose(); }}
                />
              )}
              {selected === 'members' && <MemberMatrix key={workspace?.id} workspaceId={workspace?.id} onMembershipChanged={onMembershipChanged} />}
              {selected === 'tags' && <TagSettings key={workspace?.id} />}
              {selected === 'audit' && <AuditLogConsole key={workspace?.id} workspaceId={workspace?.id} />}
              {selected === 'storage' && (
                <StorageQuotaView
                  key={workspace?.id}
                  workspaceId={workspace?.id}
                  canViewStats={canAdmin}
                  canEditFiles={canEdit}
                  onSelectDoc={(docId) => { onSelectDoc?.(docId); onClose(); }}
                />
              )}
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
