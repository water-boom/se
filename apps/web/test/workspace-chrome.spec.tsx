import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AuditAction, UserRole, type WorkspaceSummary } from '@syncnote/shared';
import { AppStatus } from '../src/components/Layout/AppStatus';
import { getSettingsTabs, parseSettingsTab } from '../src/components/Settings/SettingsModal';
import { getAuditActionLabel } from '../src/components/Settings/tabs/AuditLogConsole';
import { MEMBER_REMOVAL_NOTICE } from '../src/components/Settings/tabs/MemberMatrix';

const workspace = (role: UserRole): WorkspaceSummary => ({
  icon: null, id: 'space-fixture', name: 'Example', slug: 'example', role,
  ownerId: 'owner-fixture', createdAt: '2026-12-16T00:00:00.000Z',
});

describe('workspace chrome and settings navigation', () => {
  it('never treats untrusted settings URL input as a tab', () => {
    expect(parseSettingsTab('members')).toBe('members');
    expect(parseSettingsTab('toString')).toBe('general');
    expect(parseSettingsTab('unrecognized')).toBe('general');
    expect(parseSettingsTab(null)).toBe('general');
  });

  it('shows only settings permitted by the workspace role', () => {
    expect(getSettingsTabs(null)).toEqual(['profile', 'security']);
    const reader = getSettingsTabs(workspace(UserRole.VIEWER));
    expect(reader).toEqual(['profile', 'security', 'general', 'members', 'storage']);
    const editor = getSettingsTabs(workspace(UserRole.EDITOR));
    expect(editor).toContain('tags');
    expect(editor).not.toContain('audit');
    for (const role of [UserRole.OWNER, UserRole.ADMIN]) {
      const manager = getSettingsTabs(workspace(role));
      expect(manager).toContain('tags');
      expect(manager).toContain('audit');
    }
  });

  it('announces loading and makes recovery and navigation reachable', () => {
    const loading = renderToStaticMarkup(<AppStatus loading context="知识库" title="正在加载" description="请稍候" />);
    expect(loading).toContain('role="status"');
    expect(loading).toContain('<h1');
    const unavailable = renderToStaticMarkup(
      <AppStatus context="知识库" title="无法打开" description="页面不存在或不可见"
        isSidebarOpen={false} onToggleSidebar={() => {}} actions={<button type="button">重试链接</button>} />,
    );
    expect(unavailable).toContain('role="alert"');
    expect(unavailable).toContain('aria-controls="noter-left-sidebar"');
    expect(unavailable).toContain('aria-expanded="false"');
    expect(unavailable).toContain('重试链接');
  });

  it('tells managers that removing a member also invalidates that member’s share links', () => {
    expect(MEMBER_REMOVAL_NOTICE).toContain('活跃协同连接将断开');
    expect(MEMBER_REMOVAL_NOTICE).toContain('该成员在此空间创建的分享链接也将失效');
  });

  it('provides a readable audit label for every shared event, including workspace template lifecycle', () => {
    expect(getAuditActionLabel(AuditAction.TEMPLATE_CREATE)).toBe('创建空间模板');
    expect(getAuditActionLabel(AuditAction.TEMPLATE_UPDATE)).toBe('更新空间模板');
    expect(getAuditActionLabel(AuditAction.TEMPLATE_DELETE)).toBe('删除空间模板');
    for (const action of Object.values(AuditAction)) {
      expect(getAuditActionLabel(action)).toMatch(/\p{Script=Han}/u);
    }
    expect(getAuditActionLabel('FUTURE_SERVER_EVENT')).toBe('FUTURE_SERVER_EVENT');
    expect(getAuditActionLabel('constructor')).toBe('constructor');
  });
});
