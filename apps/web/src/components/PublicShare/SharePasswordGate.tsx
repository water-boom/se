import { FormEvent } from 'react';
import { ArrowRight, Lock } from 'lucide-react';
import type { PublicShareMetadata } from '@syncnote/shared';
import { Button, Input } from '../ui';

export interface SharePasswordGateProps {
  metadata: PublicShareMetadata | null;
  initialLoading: boolean;
  effectiveIncludeChildren: boolean;
  currentTitle: string;
  password: string;
  verifying: boolean;
  onPasswordChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
}

export function SharePasswordGate({
  metadata,
  initialLoading,
  effectiveIncludeChildren,
  currentTitle,
  password,
  verifying,
  onPasswordChange,
  onSubmit,
}: SharePasswordGateProps) {
  return (
    <main id="share-access" tabIndex={-1} className="mx-auto max-w-[458px] px-6 pb-12 pt-[clamp(3rem,15vh,10rem)] outline-none print:hidden">
      {initialLoading ? (
        <p role="status" className="text-sm text-ink-muted">正在打开分享内容…</p>
      ) : metadata?.hasPassword ? (
        <>
          <div className="mb-3 flex items-center gap-2 border-l-2 border-accent pl-3 text-[13px] font-medium text-accent">
            <Lock size={15} aria-hidden="true" />
            {effectiveIncludeChildren ? '受保护的共享目录' : '受保护的共享文档'}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{currentTitle}</h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-muted">请输入分享人提供的密码。无需注册 Noter 账号。</p>
          <form onSubmit={onSubmit} className="mt-7 space-y-3">
            <label htmlFor="public-share-password" className="block text-[13px] font-medium">访问密码</label>
            <Input
              aria-label="分享密码"
              id="public-share-password"
              name="public-share-password"
              type="password"
              autoComplete="current-password"
              maxLength={128}
              required
              disabled={verifying}
              className="h-11 text-base sm:text-sm"
              value={password}
              onChange={(event) => onPasswordChange(event.target.value)}
            />
            <Button type="submit" disabled={verifying || !password.trim()} className="h-11 w-full">
              {verifying ? '正在验证…' : '验证并进入'}
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </form>
        </>
      ) : (
        <>
          <h1 className="text-xl font-semibold">暂时无法打开分享</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">如果重试后仍未恢复，请向分享人确认链接和有效期。</p>
        </>
      )}
    </main>
  );
}
