import { describe, expect, it } from 'vitest';
import { teamAvailability, teamRequirement } from '../src/hooks/useTeamAvailability';

describe('Atelier team surface states', () => {
  const team = { demo: false, authenticated: true, browserOnline: true, workspaceId: 'ws-test' };

  it('distinguishes demo, missing authentication, lost network, and no workspace', () => {
    expect(teamAvailability({ ...team, demo: true })).toBe('demo');
    expect(teamAvailability({ ...team, authenticated: false })).toBe('signed-out');
    expect(teamAvailability({ ...team, browserOnline: false })).toBe('offline');
    expect(teamAvailability({ ...team, workspaceId: undefined })).toBe('no-workspace');
    expect(teamAvailability(team)).toBe('ready');
  });

  it('does not mislabel a signed-in disconnect as demo or require signing in again', () => {
    const message = teamRequirement('offline', '查看审计记录');
    expect(message).toBe('网络已断开，恢复连接后再查看审计记录。');
    expect(message).not.toMatch(/体验|登录/);
    expect(teamRequirement('demo', '查看审计记录')).toContain('本地体验不连接团队空间');
  });
});
