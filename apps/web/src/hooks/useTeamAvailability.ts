import { useEffect, useState } from 'react';
import { apiClient } from '../services/apiClient';
import { kbStore } from '../services/knowledgeBaseStore';

export type TeamAvailability = 'demo' | 'signed-out' | 'offline' | 'no-workspace' | 'ready';

export function teamAvailability(input: {
  demo: boolean;
  authenticated: boolean;
  browserOnline: boolean;
  workspaceId?: string | null;
}): TeamAvailability {
  if (input.demo) return 'demo';
  if (!input.authenticated) return 'signed-out';
  if (!input.browserOnline) return 'offline';
  if (!input.workspaceId) return 'no-workspace';
  return 'ready';
}

export function teamRequirement(state: TeamAvailability, action: string): string {
  switch (state) {
    case 'demo': return `本地体验不连接团队空间。退出体验并登录团队账号后，才能${action}。`;
    case 'signed-out': return `请先登录团队账号，再${action}。`;
    case 'offline': return `网络已断开，恢复连接后再${action}。`;
    case 'no-workspace': return `请先进入一个有权访问的团队空间，再${action}。`;
    case 'ready': return '';
  }
}

export function useBrowserOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' || navigator.onLine !== false,
  );
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);
  return online;
}

export function useTeamAvailability(workspaceId?: string | null): TeamAvailability {
  const browserOnline = useBrowserOnline();
  return teamAvailability({
    demo: kbStore.getIsDemoMode(),
    authenticated: Boolean(apiClient.getToken()),
    browserOnline,
    workspaceId,
  });
}
