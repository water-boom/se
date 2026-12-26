import { FormEvent, useEffect, useRef, useState } from 'react';
import { ArrowRight, CircleAlert, Compass, Eye, EyeOff, Loader2, Moon, Sun, Users } from 'lucide-react';
import { UserProfile } from '@syncnote/shared';
import { isDemoEnabled } from '../config/demo';
import { formatApiErrorMessage } from '../lib/errorMessage';
import { apiClient } from '../services/apiClient';
import { useTheme } from '../stores/themeStore';
import { BrandMark } from './BrandMark';
import { Button, Input } from './ui';

function Wordmark() {
  return (
    <div className="inline-flex items-center gap-2.5 text-xl font-semibold tracking-tight text-ink">
      <BrandMark className="h-8 w-8" />
      <span>Noter</span>
    </div>
  );
}

/** The same three folded planes as the mark, drawn as a ruled, open folio. */
function IndexFolio() {
  return (
    <svg
      className="block h-auto w-full max-w-[440px]"
      viewBox="0 0 440 254"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M14 28h412M14 68h412M14 108h412M14 148h412M14 188h412M14 228h412M44 12v232M102 12v232M160 12v232M218 12v232M276 12v232M334 12v232M392 12v232"
        stroke="var(--nt-line)"
      />
      <path
        d="M40 28h8m-4-4v8m344-4h8m-4-4v8M40 228h8m-4-4v8m344-4h8m-4-4v8"
        stroke="var(--nt-control)"
      />
      <path d="m76 222 86-32 86 43 112-34v-16l-111 33-88-43-85 32v17Z" fill="var(--nt-accent-soft)" />
      <path d="m74 78 86-34v134l-86 34V78Z" fill="var(--nt-surface)" stroke="var(--nt-line-strong)" />
      <path d="m160 44 88 47v134l-88-47V44Z" fill="var(--nt-accent-btn)" />
      <path d="m248 91 112-36v134l-112 36V91Z" fill="var(--nt-surface)" stroke="var(--nt-line-strong)" />
      <path d="m74 78 9-3.6v134l-9 3.6V78Z" fill="var(--nt-accent)" />
      <path
        d="m99 101 39-15m-39 42 46-18m-46 34 46-18m-46 34 37-15m-37 31 46-18m-46 33 25-9"
        stroke="var(--nt-control)"
        strokeOpacity=".65"
        strokeWidth="1.5"
      />
      <path
        d="m177 80 54 29m-54-11 39 21m-39 0 54 29m-54-11 39 21m-39 0 54 29"
        stroke="white"
        strokeOpacity=".34"
        strokeWidth="1.5"
      />
      <path d="m269 107 48-15v13l-48 15v-13Z" fill="var(--nt-accent-soft)" />
      <path
        d="m269 138 69-22m-69 39 69-22m-69 39 57-18m-57 35 69-22"
        stroke="var(--nt-control)"
        strokeOpacity=".65"
        strokeWidth="1.5"
      />
      <path d="m352 57 8-2v26l-8 3V57Z" fill="var(--nt-accent)" />
    </svg>
  );
}

export function AuthScreen({
  onAuthenticated,
  context,
}: {
  context?: 'invite' | 'share';
  onAuthenticated: (user: UserProfile, meta?: { isNewAccount?: boolean }) => void;
}) {
  const [registering, setRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const modeHeading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const { resolved, toggle } = useTheme();

  useEffect(() => {
    if (focusHeading.current) {
      focusHeading.current = false;
      modeHeading.current?.focus({ preventScroll: true });
    }
  }, [registering]);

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
      onAuthenticated(user, { isNewAccount: registering });
    } catch (err) {
      setError(formatApiErrorMessage(err, '请求失败，请稍后重试'));
    } finally {
      setBusy(false);
    }
  };

  const switchMode = () => {
    focusHeading.current = true;
    setRegistering((previous) => !previous);
    setError('');
    setPassword('');
    setShowPassword(false);
  };

  return (
    <main className="sn-auth min-h-dvh bg-canvas text-ink lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="hidden flex-col border-r border-line bg-sidebar px-[clamp(2rem,5.2vw,6rem)] py-10 lg:flex">
        <header className="flex items-center justify-between gap-4 border-b border-line pb-5">
          <Wordmark />
          <span className="text-xs font-medium text-ink-muted">团队知识库</span>
        </header>
        <div className="flex flex-1 flex-col justify-center self-center py-12">
          <IndexFolio />
          <div className="mt-8 border-l-[3px] border-accent pl-4">
            <p className="text-[clamp(1.5rem,2.2vw,2.125rem)] font-semibold leading-[1.32] tracking-tight text-ink">
              做过的事，<br />
              下一位同事找得到。
            </p>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">
              查阅规范、手册和决策，知道下一步怎么做。
            </p>
          </div>
        </div>
        <p className="flex items-center gap-2 border-t border-line pt-5 text-xs font-medium text-ink-muted">
          <Users size={15} aria-hidden="true" />
          在线文档 · 实时协作
        </p>
      </aside>

      <div className="relative flex min-h-dvh min-w-0 items-center justify-center px-6 pb-10 pt-20 sm:px-10 lg:min-h-0 lg:py-16">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-5 top-5 h-11 w-11 sm:right-8 sm:top-8"
          onClick={toggle}
          aria-label={resolved === 'dark' ? '切换浅色主题' : '切换深色主题'}
          title={resolved === 'dark' ? '浅色主题' : '深色主题'}
        >
          {resolved === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        </Button>
        <section className="w-full max-w-[392px]" aria-labelledby="noter-auth-title">
          <div className="mb-8 lg:hidden"><Wordmark /></div>
          <p className="mb-3 flex items-center gap-2 text-xs font-semibold text-accent">
            <span aria-hidden="true" className="h-0.5 w-4 bg-accent" />
            {context === 'invite' ? '空间邀请' : context === 'share' ? '共享文档' : '工作空间'}
          </p>
          <h1 id="noter-auth-title" ref={modeHeading} tabIndex={-1} className="text-[clamp(1.75rem,2.5vw,2.25rem)] font-semibold leading-tight tracking-tight focus:outline-none">
            {registering ? '创建个人账号' : '登录 Noter'}
          </h1>
          <p className="mb-7 mt-2.5 text-sm leading-relaxed text-ink-muted">
            {context === 'invite' ? '登录或创建账号后，查看邀请并确认加入空间。' :
              context === 'share' ? '登录或创建账号后返回当前分享页。已有编辑权限的成员可进入编辑器。' :
              registering ? '注册后可通过邀请链接加入已有空间。' : '使用注册时的邮箱和密码。'}
          </p>

          <form onSubmit={submit} className="space-y-4" aria-busy={busy}>
            <div className="space-y-1.5">
              <label className="block text-[13px] font-medium" htmlFor="noter-auth-email">邮箱地址</label>
              <Input
                id="noter-auth-email"
                name="email"
                type="email"
                required
                disabled={busy}
                autoComplete={registering ? 'email' : 'username'}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="h-11 px-3 text-base sm:text-sm"
              />
            </div>

            {registering && (
              <div className="space-y-1.5">
                <label className="block text-[13px] font-medium" htmlFor="noter-auth-username">显示名称</label>
                <Input
                  id="noter-auth-username"
                  name="username"
                  required
                  disabled={busy}
                  autoComplete="nickname"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  className="h-11 px-3 text-base sm:text-sm"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-[13px] font-medium" htmlFor="noter-auth-password">密码</label>
              <div className="relative">
                <Input
                  id="noter-auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  disabled={busy}
                  minLength={registering ? 8 : undefined}
                  autoComplete={registering ? 'new-password' : 'current-password'}
                  aria-describedby={registering ? 'noter-auth-password-hint' : undefined}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="h-11 pl-3 pr-12 text-base sm:text-sm"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={busy}
                  onClick={() => setShowPassword((previous) => !previous)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  className="absolute inset-y-0 right-0 h-11 w-11"
                >
                  {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                </Button>
              </div>
              {registering && <p id="noter-auth-password-hint" className="text-xs text-ink-muted">至少 8 位字符。</p>}
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-status-danger/30 bg-status-danger/10 px-3 py-2.5 text-sm leading-relaxed text-status-danger"
              >
                <CircleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <p>{error}</p>
              </div>
            )}

            <Button disabled={busy} size="lg" className="h-11 w-full justify-between px-3.5" type="submit">
              <span>{busy ? (registering ? '正在创建…' : '正在登录…') : (registering ? '创建账号' : '登录工作空间')}</span>
              {busy ? <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" />}
            </Button>
          </form>

          {!context && isDemoEnabled && (
            <Button
              type="button"
              disabled={busy}
              variant="outline"
              size="lg"
              className="mt-3 h-11 w-full justify-start px-3.5"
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
              <Compass size={16} className="text-accent" aria-hidden="true" />
              <span>先逛逛体验空间</span>
            </Button>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-x-2 border-t border-line text-[13px] text-ink-muted">
            <span>{registering ? '已有账号？' : '还没有账号？'}</span>
            <button
              type="button"
              disabled={busy}
              className="nt-focus min-h-11 rounded-sm font-medium text-accent hover:text-accent-deep hover:underline disabled:opacity-50"
              onClick={switchMode}
            >
              {registering ? '返回登录' : '创建账号'}
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
