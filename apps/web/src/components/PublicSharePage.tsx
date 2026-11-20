import { FormEvent, useEffect, useState } from 'react';
import { CommentDto, DocumentDetailResponse, PublicShareMetadata } from '@syncnote/shared';
import { addShareComment, getShareComments, getShareMetadata, openShare, refreshShareImages, shareHeaders } from '../services/publicShare';
import { API_BASE_URL } from '../services/apiClient';
import { ReadOnlyDocument } from './Editor/ReadOnlyDocument';
import { FormulaText } from './Editor/FormulaText';

export function PublicSharePage({ token }: { token: string }) {
  const [metadata, setMetadata] = useState<PublicShareMetadata | null>(null);
  const [doc, setDoc] = useState<DocumentDetailResponse | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [comments, setComments] = useState<CommentDto[]>([]);
  const [comment, setComment] = useState('');

  useEffect(() => {
    if (!doc) return;
    let active = true;
    void getShareComments(token, doc.id).then(list => { if (active) setComments(list); }).catch(() => {});
    if (doc.contentAst?.content?.some((node: any) => node.type === 'image')) {
      void refreshShareImages(token, doc.contentAst).then(ast => {
        if (active) setDoc(current => current ? { ...current, contentAst: ast } : current);
      }).catch(() => {});
    }
    return () => { active = false; };
  }, [doc?.id, token]);

  const submitComment = async (event: FormEvent) => {
    event.preventDefault();
    if (!doc || !comment.trim() || busy) return;
    setBusy(true);
    try { await addShareComment(token, doc.id, comment.trim()); setComment(''); setComments(await getShareComments(token, doc.id)); }
    catch (err) { setError(err instanceof Error ? err.message : '评论失败'); }
    finally { setBusy(false); }
  };

  const exportFile = async (format: string) => {
    if (!doc) return;
    try {
      const response = await fetch(`${API_BASE_URL}/documents/${encodeURIComponent(doc.id)}/export?format=${format}`, { headers: shareHeaders(token) });
      if (!response.ok) throw new Error('导出失败或分享权限已失效');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url; link.download = `${doc.title}.${format === 'markdown' ? 'md' : format}`;
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) { setError(err instanceof Error ? err.message : '导出失败'); }
  };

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
      {doc && <>
        {metadata?.allowExport && <div className="mb-5 flex gap-3">{['markdown', 'html', 'pdf', 'docx'].map(format =>
          <button key={format} className="rounded border px-3 py-1 text-xs" onClick={() => void exportFile(format)}>导出 {format === 'docx' ? 'Word' : format.toUpperCase()}</button>)}</div>}
        <article className="break-words text-sm leading-7 text-gray-800" onCopy={metadata?.allowExport ? undefined : event => event.preventDefault()} onContextMenu={metadata?.allowExport ? undefined : (event) => event.preventDefault()}>
          {doc.contentAst?.content?.length ? <ReadOnlyDocument ast={doc.contentAst} /> : <FormulaText text={doc.contentMd || '此文档暂无正文。'} />}
        </article>
        {metadata?.permission === 'COMMENT' && <section className="mt-8 border-t pt-5" aria-label="分享讨论">
          <h2 className="mb-3 font-semibold">讨论</h2>
          {comments.map(item => <p key={item.id} className="mb-3"><strong>{item.authorName}：</strong>{item.content}</p>)}
          <form onSubmit={submitComment}><textarea aria-label="评论内容" value={comment} onChange={event => setComment(event.target.value)} required maxLength={10000} className="w-full rounded border p-2" />
            <button disabled={busy || !comment.trim()} className="mt-2 rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50">发表评论</button></form>
        </section>}
      </>}
    </div>
  </main>;
}
