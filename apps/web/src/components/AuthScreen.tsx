import { FormEvent, useState } from 'react';
import { UserProfile } from '@syncnote/shared';
import { apiClient } from '../services/apiClient';
import { ArrowRight, ArrowUpRight, BookOpen, Check, Compass, Users } from 'lucide-react';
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
          <div className="sn-welcome-art" aria-hidden="true"><div className="sn-art-orbit" /><div className="sn-art-paper sn-art-paper-back" /><div className="sn-art-paper sn-art-paper-front"><span className="sn-art-document-icon"><BookOpen size={24} /></span><span className="sn-art-label">TEAM KNOWLEDGE</span><strong>属于你们的知识手册</strong><i /><i /><i /><div className="sn-art-paper-footer"><span>记录 · 连接 · 共创</span><Check size={13} /></div></div><span className="sn-art-spark sn-art-spark-one">✳</span><span className="sn-art-spark sn-art-spark-two">✧</span><div className="sn-art-note"><Users size={15} /><span>一个团队，更多可能</span></div></div>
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
