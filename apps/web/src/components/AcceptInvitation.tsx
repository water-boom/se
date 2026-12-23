import { useEffect, useState } from 'react';
import { type InvitationPreview, UserRole } from '@syncnote/shared';
import { apiClient } from '../services/apiClient';
import { buildWorkspacePath, buildAppPath } from '../services/workspaceNavigation';
import { formatApiErrorMessage } from '../lib/errorMessage';
import { BrandMark } from './BrandMark';
import { Button } from './ui';

export function AcceptInvitation({ token, onLogout }: { token: string; onLogout: () => void }) {
  const [info, setInfo] = useState<InvitationPreview>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    setInfo(undefined);
    void apiClient
      .resolveInvitation(token, 'preview')
      .then((result) => {
        if (active) setInfo(result);
      })
      .catch((e) => {
        if (active) setError(formatApiErrorMessage(e, '邀请无效或已过期。'));
      });
    return () => {
      active = false;
    };
  }, [token, retry]);
  async function join() {
    if (!info || busy) return;
    setBusy(true);
    try {
      const result = info.alreadyMember ? info : await apiClient.resolveInvitation(token, 'accept');
      window.location.replace(buildWorkspacePath(result.workspaceId));
    } catch (e) {
      setError(formatApiErrorMessage(e, '无法加入，请重新检查邀请。'));
      setBusy(false);
    }
  }
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-4 text-ink">
      <section className="w-full max-w-md space-y-5 rounded-xl border border-line bg-surface p-7 shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <BrandMark className="h-7 w-7" />
          Noter · 空间邀请
        </div>
        {error ? (
          <>
            <p role="alert" className="text-sm text-status-danger">
              {error}
            </p>
            <Button variant="outline" onClick={() => setRetry((x) => x + 1)}>
              重新检查
            </Button>
          </>
        ) : info ? (
          <>
            <h1 className="break-words text-xl font-semibold">
              {info.alreadyMember ? '进入' : '加入'}「{info.workspaceName}」
            </h1>
            <p className="text-sm leading-6 text-ink-muted">
              {info.alreadyMember
                ? '你已是空间成员，现有权限保持不变。'
                : info.role === UserRole.EDITOR
                  ? '你将成为编辑成员，可创建和编辑获准的文档。'
                  : '你将成为只读成员，可阅读获准的文档。'}
            </p>
            <Button className="w-full" disabled={busy} onClick={() => void join()}>
              {info.alreadyMember ? '进入空间' : '确认加入空间'}
            </Button>
          </>
        ) : (
          <p role="status">正在检查邀请…</p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="break-all">{apiClient.getCurrentUser()?.email}</span>
          <button disabled={busy} onClick={onLogout} className="text-accent">
            切换账号
          </button>
          <a href={buildAppPath()}>返回工作台</a>
        </div>
      </section>
    </main>
  );
}
