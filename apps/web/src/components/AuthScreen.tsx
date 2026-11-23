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
          <p className="sn-eyebrow">A LITTLE SPACE FOR BIG IDEAS</p>
          <h2>让每一个想法，<br />都有<span>生长的空间。</span></h2>
          <p>记录灵感，连接知识。<br />和团队一起，把今天的经验写成明天的答案。</p>
          <div className="sn-welcome-art" aria-hidden="true">
            <svg
              className="w-full h-full max-h-[190px] drop-shadow-sm select-none"
              viewBox="0 0 260 190"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <linearGradient id="sn-auth-card-grad" x1="50" y1="20" x2="200" y2="170" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="100%" stopColor="#f7faf8" />
                </linearGradient>
                <filter id="sn-auth-shadow" x="30" y="10" width="180" height="170" filterUnits="userSpaceOnUse">
                  <feDropShadow dx="0" dy="6" stdDeviation="8" floodColor="#195a47" floodOpacity="0.12" />
                </filter>
              </defs>

              {/* Decorative Background Orbits */}
              <circle cx="160" cy="95" r="75" stroke="#287d67" strokeWidth="1" strokeDasharray="4 4" strokeOpacity="0.25" />
              <circle cx="160" cy="95" r="50" stroke="#287d67" strokeWidth="1" strokeOpacity="0.15" />
              
              {/* Back tilted paper card */}
              <rect x="75" y="24" width="130" height="140" rx="12" fill="#dcefe7" stroke="#bde0d2" strokeWidth="1" transform="rotate(7 140 94)" opacity="0.8" />
              
              {/* Main front knowledge paper */}
              <g filter="url(#sn-auth-shadow)">
                <rect x="52" y="18" width="136" height="148" rx="12" fill="url(#sn-auth-card-grad)" stroke="#e2ece7" strokeWidth="1" />
                {/* Header Icon Pill */}
                <rect x="66" y="32" width="28" height="28" rx="7" fill="#e6f0e8" />
                <path d="M74 41v10c1.5-1 3.5-1 5 0v-10c-1.5-1-3.5-1-5 0z" fill="#287d67" />
                <path d="M79 41v10c1.5-1 3.5-1 5 0v-10c-1.5-1-3.5-1-5 0z" fill="#195a47" />

                {/* Card Title Lines */}
                <rect x="102" y="36" width="68" height="7" rx="3.5" fill="#203d32" opacity="0.85" />
                <rect x="102" y="47" width="46" height="5" rx="2.5" fill="#78867d" opacity="0.6" />

                {/* Content Paragraph Lines */}
                <rect x="66" y="74" width="108" height="5" rx="2.5" fill="#e2e8e1" />
                <rect x="66" y="85" width="96" height="5" rx="2.5" fill="#e2e8e1" />
                <rect x="66" y="96" width="104" height="5" rx="2.5" fill="#e2e8e1" />
                <rect x="66" y="107" width="72" height="5" rx="2.5" fill="#e2e8e1" />

                {/* Bottom Footer Status Bar */}
                <line x1="66" y1="126" x2="174" y2="126" stroke="#edf2ee" strokeWidth="1" />
                <circle cx="73" cy="138" r="4" fill="#287d67" />
                <rect x="83" y="135" width="48" height="6" rx="3" fill="#287d67" opacity="0.75" />
                <circle cx="166" cy="138" r="6" fill="#e6f0e8" />
                <path d="M164 138l1.5 1.5 3-3" stroke="#287d67" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
              </g>

              {/* Floating Knowledge Tag Pill */}
              <g transform="translate(14, 115)">
                <rect x="0" y="0" width="88" height="28" rx="8" fill="#ffffff" stroke="#e2ece7" strokeWidth="1" />
                <circle cx="14" cy="14" r="5" fill="#e6f0e8" />
                <circle cx="14" cy="14" r="2.5" fill="#287d67" />
                <rect x="25" y="11" width="48" height="6" rx="3" fill="#203d32" opacity="0.8" />
              </g>

              {/* Floating Sparkles & Accents */}
              <circle cx="218" cy="46" r="3" fill="#287d67" opacity="0.6" />
              <circle cx="228" cy="130" r="4" fill="#d97706" opacity="0.5" />
              <path d="M38 48L40 43L45 45L40 47L38 52L36 47L31 45L36 43Z" fill="#287d67" opacity="0.4" />
              <path d="M226 84L227.5 80L231.5 81.5L227.5 83L226 87L224.5 83L220.5 81.5L224.5 80Z" fill="#195a47" opacity="0.4" />
            </svg>
          </div>
        </div>
        <p className="sn-auth-footnote"><span className="sn-tiny-sun" />让知识留在团队里，让协作更进一步。</p>
      </aside>
      <div className="sn-auth-form-side">
        <section className="sn-auth-card">
          <div className="sn-auth-brand sn-auth-mobile-brand"><BrandMark /><span>SyncNote</span></div>
          <span className="sn-section-kicker">{registering ? 'START SOMETHING GREAT' : 'WELCOME BACK'}</span>
          <h1>{registering ? '开启你的知识空间' : '欢迎回到 SyncNote'}</h1>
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
