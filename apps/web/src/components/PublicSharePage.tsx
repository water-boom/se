import { FormEvent, useEffect, useState } from 'react';
import { DocumentDetailResponse, PublicShareMetadata } from '@syncnote/shared';
import { getShareMetadata, openShare } from '../services/publicShare';
import { FormulaText } from './Editor/FormulaText';

export function PublicSharePage({ token }: { token: string }) {
  const [metadata, setMetadata] = useState<PublicShareMetadata | null>(null);
  const [doc, setDoc] = useState<DocumentDetailResponse | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let active = true;
    getShareMetadata(token).then(async (meta) => {
      if (!active) return;
      setMetadata(meta);
      if (!meta.hasPassword) {
        const document = await openShare(token);
        if (active) setDoc(document);
      }
    }).catch((err) => { if (active) setError(err instanceof Error ? err.message : '分享链接无法访问'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [token]);

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try { setDoc(await openShare(token, password)); setPassword(''); }
    catch (err) { setError(err instanceof Error ? err.message : '验证失败'); }
    finally { setBusy(false); }
  };

  return <main className="min-h-screen bg-[#f7f7f5] px-4 py-10">
    <div className="mx-auto max-w-3xl rounded-xl border border-gray-200 bg-white p-6 sm:p-10 shadow-sm">
      <div className="mb-6 text-sm text-gray-500">SyncNote · 分享文档</div>
      {metadata && <h1 className="mb-6 text-2xl font-semibold">{metadata.title}</h1>}
      {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
      {busy && <p className="text-sm text-gray-500">正在加载…</p>}
      {!doc && metadata?.hasPassword && <form onSubmit={verify} className="flex flex-col gap-3 sm:flex-row">
        <input aria-label="分享密码" id="public-share-password" name="public-share-password" autoComplete="current-password" spellCheck={false} className="rounded border border-gray-300 px-3 py-2" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <button disabled={busy} className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50">验证并查看</button>
      </form>}
      {doc && <article className="whitespace-pre-wrap break-words text-sm leading-7 text-gray-800" onContextMenu={metadata?.allowExport ? undefined : (event) => event.preventDefault()}><FormulaText text={doc.contentMd || '此文档暂无正文。'} /></article>}
    </div>
  </main>;
}
