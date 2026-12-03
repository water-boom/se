import { FormEvent, useState } from 'react';
import { UserProfile } from '@syncnote/shared';
import { apiClient } from '../services/apiClient';
import { ArrowRight, ArrowUpRight, Compass, Eye, EyeOff } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { Button, Input } from './ui';
import { formatApiErrorMessage } from '../lib/errorMessage';
import { isDemoEnabled } from '../config/demo';

export function AuthScreen({ onAuthenticated }: { onAuthenticated: (user: UserProfile) => void }) {
  const [registering, setRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const user = registering
        ? await apiClient.register(email.trim(), username.trim(), password)
        : await apiClient.login(email.trim(), password);
      setPassword('');
      onAuthenticated(user);
    } catch (err) {
      setError(formatApiErrorMessage(err, '请求失败，请稍后重试'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="sn-auth grid min-h-dvh grid-cols-1 bg-canvas text-ink lg:grid-cols-2">
      {/* Left Architectural Editorial Column */}
      <aside className="hidden lg:flex flex-col justify-between border-r border-line bg-sidebar px-12 py-11 xl:px-20">
        <div className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-ink">
          <BrandMark />
          <span>Noter</span>
        </div>

        <div className="my-auto py-8">
          <p className="font-mono-tabular mb-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">
            ATELIER KNOWLEDGE STUDIO
          </p>
          <h2 className="font-serif-editorial text-[clamp(30px,3.2vw,44px)] font-semibold leading-[1.32] tracking-[-0.02em] text-ink">
            让每一个想法，
            <br />
            都有<span className="text-accent">生长的空间。</span>
          </h2>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-muted">
            记录灵感，沉淀体系。在静谧的纸墨空间里，与团队完成真正高效的长期写作与评审。
          </p>

          {/* Architectural Geometric Plate */}
          <div className="mt-8 w-full max-w-[300px]" aria-hidden="true">
            <svg viewBox="0 0 280 150" fill="none" className="w-full">
              <path d="M0 120 Q 70 70, 140 96 T 280 58" stroke="var(--nt-line-strong)" strokeWidth="1" />
              <path d="M0 98 Q 85 50, 155 78 T 280 38" stroke="var(--nt-line)" strokeWidth="1" />
              <rect x="40" y="16" width="168" height="114" rx="8" fill="var(--nt-surface)" stroke="var(--nt-line-strong)" strokeWidth="1" />
              <rect x="56" y="34" width="64" height="6" rx="3" fill="var(--nt-ink)" opacity="0.82" />
              <rect x="56" y="48" width="132" height="4" rx="2" fill="var(--nt-line-strong)" />
              <rect x="56" y="59" width="118" height="4" rx="2" fill="var(--nt-line-strong)" />
              <rect x="56" y="70" width="96" height="4" rx="2" fill="var(--nt-line-strong)" />
              <line x1="56" y1="90" x2="192" y2="90" stroke="var(--nt-line)" strokeWidth="1" />
              <circle cx="62" cy="105" r="3.5" fill="var(--nt-accent)" />
              <rect x="72" y="102.5" width="52" height="5" rx="2.5" fill="var(--nt-muted)" opacity="0.55" />
            </svg>
          </div>
        </div>

        <p className="flex items-center gap-2 text-xs text-ink-muted">
          <span className="h-2 w-2 rounded-full bg-accent ring-4 ring-accent-soft" />
          <span>100% 本地自托管 · 静谧写作与实时协同</span>
        </p>
      </aside>

      {/* Right Auth Form Column */}
      <div className="flex items-center justify-center px-6 py-12 sm:px-10">
        <section className="w-full max-w-[360px]">
          <div className="mb-8 inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-ink lg:hidden">
            <BrandMark />
            <span>Noter</span>
          </div>

          <h1 className="font-serif-editorial text-3xl font-semibold tracking-tight text-ink">
            {registering ? '开启你的知识工坊' : '欢迎回到 Noter'}
          </h1>
          <p className="mt-2 mb-7 text-xs leading-relaxed text-ink-muted">
            {registering
              ? '创建团队账号，开启协同知识沉淀。'
              : '登录工作空间，继续未完的写作与评审。'}
          </p>

          <form onSubmit={submit} className="space-y-4">
            <label className="block space-y-1.5 text-xs font-medium text-ink">
              <span>邮箱地址</span>
              <Input
                type="email"
                placeholder="请输入你的工作邮箱"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="h-10 px-3.5"
              />
            </label>

            {registering && (
              <label className="block space-y-1.5 text-xs font-medium text-ink">
                <span>你的名字</span>
                <Input
                  placeholder="团队中该如何称呼你？"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  className="h-10 px-3.5"
                />
              </label>
            )}

            <label className="block space-y-1.5 text-xs font-medium text-ink">
              <span>密码</span>
              <div className="relative flex items-center">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  placeholder={registering ? '设置至少 8 位密码' : '请输入你的密码'}
                  required
                  minLength={registering ? 8 : undefined}
                  autoComplete={registering ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="h-10 pl-3.5 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  aria-pressed={showPassword}
                  className="absolute right-2 rounded p-1 text-ink-subtle transition-colors hover:bg-hover hover:text-ink"
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </label>

            {error && (
              <p
                role="alert"
                className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400"
              >
                {error}
              </p>
            )}

            <Button
              disabled={busy}
              variant="default"
              size="lg"
              className="mt-2 h-10 w-full"
              type="submit"
            >
              <span>{busy ? '请稍候…' : registering ? '创建账号' : '登录工作空间'}</span>
              <ArrowRight size={15} />
            </Button>
          </form>

          {isDemoEnabled && (
            <div className="mt-3">
              <Button
                type="button"
                disabled={busy}
                variant="outline"
                size="lg"
                className="h-10 w-full border-line-strong"
                onClick={() => {
                  if (busy) return;
                  const demoUser: UserProfile = {
                    id: 'user-demo',
                    username: '体验用户',
                    email: 'demo@noter.app',
                    avatarUrl: '/avatars/slate.svg',
                    createdAt: new Date().toISOString(),
                  };
                  onAuthenticated(demoUser);
                }}
              >
                <Compass size={15} className="text-accent" />
                <span>先逛逛体验空间</span>
                <ArrowUpRight size={13} className="text-ink-subtle" />
              </Button>
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            className="mt-6 block w-full text-center text-xs text-ink-muted transition-colors hover:text-ink disabled:opacity-50"
            onClick={() => {
              setRegistering(!registering);
              setError('');
              setPassword('');
            }}
          >
            {registering ? '已经有账号？' : '第一次来到这里？'}
            <span className="ml-1 font-medium text-accent">
              {registering ? '返回登录' : '创建账号'}
            </span>
          </button>
        </section>
      </div>
    </main>
  );
}
