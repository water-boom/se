import { useVisualViewport } from './hooks/useVisualViewport';
import { lazy, useEffect, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import type { UserProfile } from '@syncnote/shared';
import { AuthScreen } from './components/AuthScreen';
import { AppStatus } from './components/Layout/AppStatus';
import { ApplicationSurface } from './components/Layout/ApplicationSurface';
import { Button, TooltipProvider } from './components/ui';
import { isDemoEnabled } from './config/demo';
import { formatApiErrorMessage } from './lib/errorMessage';
import { apiClient, ApiRequestError } from './services/apiClient';
import { kbStore } from './services/knowledgeBaseStore';
import {
  buildAppPath,
  clearWorkspaceSearchPreservingHash,
  resolveAppBasePath,
} from './services/workspaceNavigation';

export { buildAppPath, resolveAppBasePath };

const AcceptInvitation = lazy(() => import('./components/AcceptInvitation').then(m => ({ default: m.AcceptInvitation })));
const WorkspaceApp = lazy(() => import('./WorkspaceApp'));
const PublicSharePage = lazy(() => import('./components/Layout/PublicShareSurface'));

const SHARE_ROUTE_PATTERN = /^(.*?)\/share(?:\/(.*))?$/;

/** undefined is the workspace route; null is an incomplete share link. */
export function readShareToken(pathname: string): string | null | undefined {
  const match = pathname.match(SHARE_ROUTE_PATTERN);
  if (!match) return undefined;
  const rest = match[2];
  if (!rest) return null;
  const segmentMatch = rest.match(/^([^/]+)\/?$/);
  if (!segmentMatch) return null;
  try {
    const token = decodeURIComponent(segmentMatch[1]);
    return token && /^[A-Za-z0-9_.~-]+$/.test(token) ? token : null;
  } catch {
    return null;
  }
}

export default function App() {
  useVisualViewport();
  const shareToken = readShareToken(window.location.pathname);
  return (
    <TooltipProvider delayDuration={250}>
      <Toaster
        position="bottom-center"
        toastOptions={{
          style: {
            background: 'var(--nt-ink)',
            color: 'var(--nt-canvas)',
            border: '1px solid var(--nt-line-strong)',
            fontSize: '12px',
          },
        }}
      />
      {shareToken === undefined ? (
        <AuthenticatedApp />
      ) : shareToken === null ? (
        <main className="flex min-h-dvh flex-col">
          <AppStatus
            context="公开共享"
            title="共享链接不完整或不可用"
            description="请重新复制完整链接，或向分享者索取新的链接。"
            actions={<a href={resolveAppBasePath()} className="nt-focus rounded-md bg-accent-btn px-3 py-2 text-xs font-medium text-white">返回工作台</a>}
          />
        </main>
      ) : (
        <ApplicationSurface context="公开共享">
          <PublicSharePage token={shareToken} />
        </ApplicationSurface>
      )}
    </TooltipProvider>
  );
}

function invitationFromLocation() {
  return new URLSearchParams(window.location.hash.slice(1)).get('invite');
}

function AuthenticatedApp() {
  const [invitation, setInvitation] = useState(invitationFromLocation);
  useEffect(() => {
    const update = () => setInvitation(invitationFromLocation());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const [authState, setAuthState] = useState<'checking' | 'login' | 'ready' | 'unavailable'>('checking');
  const [unavailableReason, setUnavailableReason] = useState('');
  const [retry, setRetry] = useState(0);
  const signingOut = useRef(false);

  const authenticate = (user: UserProfile, meta?: { isNewAccount?: boolean }) => {
    if (user.id === 'user-demo') {
      // An explicitly selected demo has neither a team session nor a team address.
      apiClient.clearSession();
      window.history.replaceState(null, '', resolveAppBasePath());
    } else if (meta?.isNewAccount) {
      // A newly registered account must not inherit a stale ?workspaceId/?docId from an expired session.
      clearWorkspaceSearchPreservingHash();
    }
    kbStore.prepareUser(user.id);
    setAuthState('ready');
  };

  useEffect(() => {
    let active = true;
    apiClient
      .ensureAuth()
      .then(({ user }) => {
        if (active) authenticate(user);
      })
      .catch((error) => {
        if (active) {
          if (error instanceof ApiRequestError && error.status === 401) {
            setAuthState('login');
          } else {
            setUnavailableReason(
              formatApiErrorMessage(
                error,
                isDemoEnabled
                  ? '无法连接后端服务，您可以重连或进入本地离线体验模式。'
                  : '无法连接后端服务，请检查服务地址后重试。',
              ),
            );
            setAuthState('unavailable');
          }
        }
      });
    return () => {
      active = false;
    };
  }, [retry]);

  const returnToLogin = () => {
    clearWorkspaceSearchPreservingHash();
    apiClient.clearSession();
    kbStore.suspendUser();
    setAuthState('login');
  };

  const handleLogout = async () => {
    if (signingOut.current) return;
    if (kbStore.getIsDemoMode()) {
      returnToLogin();
      return;
    }
    signingOut.current = true;
    try {
      await apiClient.logout();
    } catch {
      // ApiClient clears the local session in finally even if server revocation fails.
      toast.warning('已退出此设备。暂未能确认服务器已撤销本次会话。');
    } finally {
      clearWorkspaceSearchPreservingHash();
      kbStore.suspendUser();
      setAuthState('login');
      signingOut.current = false;
    }
  };

  if (authState === 'login') return <AuthScreen onAuthenticated={authenticate} context={invitation ? 'invite' : undefined} />;
  if (authState === 'ready' && invitation) return (
    <ApplicationSurface context="空间邀请">
      <AcceptInvitation key={invitation} token={invitation} onLogout={handleLogout} />
    </ApplicationSurface>
  );
  if (authState === 'ready') return (
    <ApplicationSurface context="知识库">
      <WorkspaceApp onLogout={handleLogout} />
    </ApplicationSurface>
  );

  return (
    <main className="flex min-h-dvh flex-col">
      {authState === 'checking' ? (
        <AppStatus
          context="登录"
          loading
          title="正在连接工作台"
          description="正在核对登录状态，请稍候。"
        />
      ) : (
        <AppStatus
          context="登录"
          title="暂时连不上 Noter"
          description={unavailableReason || '请检查本机服务或网络连接后重试。'}
          actions={(
            <>
              <Button onClick={() => {
                setAuthState('checking');
                setRetry((n) => n + 1);
              }}>
                重试连接
              </Button>
              <Button variant="outline" onClick={returnToLogin}>返回登录</Button>
              {isDemoEnabled && (
                <Button
                  variant="outline"
                  onClick={() => authenticate({
                    id: 'user-demo',
                    username: '体验用户',
                    email: 'demo@noter.app',
                    avatarUrl: '/avatars/slate.svg',
                    createdAt: new Date().toISOString(),
                  })}
                >
                  进入本地离线体验模式
                </Button>
              )}
            </>
          )}
        />
      )}
    </main>
  );
}
