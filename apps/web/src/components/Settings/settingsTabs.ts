import { UserRole, type WorkspaceSummary } from '@syncnote/shared';

export const TAB_LABELS = {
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
  const personal: SettingsTab[] = isDemoMode ? ['profile'] : ['profile', 'security'];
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
