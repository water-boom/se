import { FormEvent, useState } from 'react';
import { UserProfile } from '@syncnote/shared';
import { apiClient } from '../services/apiClient';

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
    <main className="min-h-screen flex items-center justify-center bg-[#f7f7f5] px-4">
      <section className="w-full max-w-sm rounded-xl border border-gray-200 bg-white p-7 shadow-sm">
        <div className="mb-6"><h1 className="text-xl font-semibold">SyncNote</h1><p className="mt-1 text-sm text-gray-500">{registering ? '创建账号' : '登录团队知识库'}</p></div>
        <form onSubmit={submit} className="space-y-4">
          <label className="block text-sm">邮箱<input className="mt-1 w-full rounded border border-gray-300 px-3 py-2" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {registering && <label className="block text-sm">用户名<input className="mt-1 w-full rounded border border-gray-300 px-3 py-2" required autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} /></label>}
          <label className="block text-sm">密码<input className="mt-1 w-full rounded border border-gray-300 px-3 py-2" type="password" required minLength={registering ? 8 : undefined} autoComplete={registering ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <button disabled={busy} className="w-full rounded bg-[#2383e2] px-3 py-2 text-sm font-medium text-white disabled:opacity-50" type="submit">{busy ? '请稍候…' : registering ? '注册' : '登录'}</button>
          <button
            type="button"
            className="w-full rounded border border-gray-300 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors"
            onClick={() => {
              const demoUser: UserProfile = {
                id: 'user-demo',
                username: '体验用户',
                email: 'demo@syncnote.app',
                avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=demo',
                createdAt: new Date().toISOString(),
              };
              onAuthenticated(demoUser);
            }}
          >
            以本地体验模式直接进入 (全功能编辑器)
          </button>
        </form>
        <button type="button" className="mt-4 text-sm text-blue-600" onClick={() => { setRegistering(!registering); setError(''); setPassword(''); }}>
          {registering ? '已有账号？返回登录' : '没有账号？注册'}
        </button>
      </section>
    </main>
  );
}
