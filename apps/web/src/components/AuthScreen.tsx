import { FormEvent, useState } from 'react';
import { UserProfile } from '@syncnote/shared';
import { apiClient } from '../services/apiClient';
import { ArrowRight, ArrowUpRight, Compass } from 'lucide-react';
import { BrandMark } from './BrandMark';

export function AuthScreen({ onAuthenticated }: { onAuthenticated: (user: UserProfile) => void }) {
  const [registering, setRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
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
      setError(err instanceof Error ? err.message : '请求失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="sn-auth">
      <aside className="sn-auth-story">
        <div className="sn-auth-brand"><BrandMark /><span>SyncNote</span></div>
        <div className="sn-auth-story-copy">
          <p className="sn-eyebrow font-mono-tabular">ATELIER KNOWLEDGE STUDIO</p>
          <h2 className="font-serif-editorial">让每一个想法，<br />都有<span>生长的空间。</span></h2>
          <p>记录灵感，连接知识。<br />和团队一起，把今天的经验写成明天的答案。</p>
          <div className="sn-welcome-art" aria-hidden="true">
            <svg
              className="w-full h-full max-h-[190px] select-none"
              viewBox="0 0 260 190"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <circle cx="158" cy="95" r="74" stroke="var(--nt-line-strong)" strokeWidth="1" strokeDasharray="3 4" />
              <circle cx="158" cy="95" r="48" stroke="var(--nt-line)" strokeWidth="1" />
              <rect x="74" y="24" width="130" height="140" rx="10" fill="var(--nt-subtle-bg)" stroke="var(--nt-line-strong)" strokeWidth="1" transform="rotate(6 140 94)" />
              <rect x="52" y="18" width="136" height="148" rx="10" fill="var(--nt-surface)" stroke="var(--nt-line-strong)" strokeWidth="1" />
              <rect x="66" y="32" width="26" height="26" rx="6" fill="var(--nt-accent-soft)" stroke="var(--nt-accent-border)" strokeWidth="1" />
              <path d="M74 40v10c1.5-1 3.5-1 5 0v-10c-1.5-1-3.5-1-5 0z" fill="var(--nt-accent)" />
              <path d="M79 40v10c1.5-1 3.5-1 5 0v-10c-1.5-1-3.5-1-5 0z" fill="var(--nt-ink)" opacity="0.7" />
              <rect x="100" y="36" width="68" height="6" rx="3" fill="var(--nt-ink)" opacity="0.78" />
              <rect x="100" y="46" width="44" height="4.5" rx="2.25" fill="var(--nt-muted)" opacity="0.55" />
              <rect x="66" y="74" width="108" height="4.5" rx="2.25" fill="var(--nt-line-strong)" />
              <rect x="66" y="85" width="96" height="4.5" rx="2.25" fill="var(--nt-line-strong)" />
              <rect x="66" y="96" width="104" height="4.5" rx="2.25" fill="var(--nt-line-strong)" />
              <rect x="66" y="107" width="72" height="4.5" rx="2.25" fill="var(--nt-line-strong)" />
              <line x1="66" y1="126" x2="174" y2="126" stroke="var(--nt-line)" strokeWidth="1" />
              <circle cx="72" cy="138" r="3.5" fill="var(--nt-status-ready)" />
              <rect x="82" y="135.5" width="48" height="5" rx="2.5" fill="var(--nt-muted)" opacity="0.6" />
              <circle cx="168" cy="138" r="3.5" fill="var(--nt-accent)" />
            </svg>
          </div>
        </div>
        <p className="sn-auth-footnote"><span className="sn-tiny-sun" />100% 本地自托管 · 静谧写作与实时协同</p>
      </aside>
      <div className="sn-auth-form-side">
        <section className="sn-auth-card">
          <div className="sn-auth-brand sn-auth-mobile-brand"><BrandMark /><span>SyncNote</span></div>
          <span className="sn-section-kicker font-mono-tabular">{registering ? 'CREATE WORKSPACE ACCOUNT' : 'WELCOME BACK'}</span>
          <h1 className="font-serif-editorial">{registering ? '开启你的知识工坊' : '欢迎回到 SyncNote'}</h1>
          <p className="sn-auth-description">{registering ? '创建账号，与团队一起记录、整理和分享。' : '登录团队知识库，继续未完的好想法。'}</p>
          <form onSubmit={submit} className="sn-auth-form">
            <label>邮箱地址<input type="email" placeholder="请输入你的工作邮箱" required autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></label>
            {registering && <label>你的名字<input placeholder="团队中的你，该如何称呼？" required autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} /></label>}
            <label>密码<input type="password" placeholder={registering ? '设置至少 8 位密码' : '请输入你的密码'} required minLength={registering ? 8 : undefined} autoComplete={registering ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} /></label>
            {error && <p role="alert" className="sn-auth-error">{error}</p>}
            <button disabled={busy} className="sn-button sn-button-primary sn-auth-submit" type="submit">{busy ? '请稍候…' : registering ? '创建账号' : '登录工作空间'}<ArrowRight size={16} /></button>
          </form>
          <button type="button" className="sn-auth-demo" onClick={() => {
            const demoUser: UserProfile = { id: 'user-demo', username: '体验用户', email: ['demo', 'syncnote.local'].join('@'), avatarUrl: '/avatars/blue.svg', createdAt: new Date().toISOString() };
            onAuthenticated(demoUser);
          }}><Compass size={16} />先逛逛体验空间<ArrowUpRight size={14} /></button>
          <button type="button" className="sn-auth-switch" onClick={() => { setRegistering(!registering); setError(''); setPassword(''); }}>{registering ? '已经有账号？' : '第一次来到这里？'}<span>{registering ? '返回登录' : '创建账号'}</span></button>
        </section>
      </div>
    </main>
  );
}
