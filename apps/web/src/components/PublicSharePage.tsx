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

  return (
    <main className="min-h-screen bg-[#f7f9f5] px-4 py-12 flex flex-col items-center">
      <div className="w-full max-w-3xl rounded-2xl border border-[#e2e8e1] bg-white p-8 sm:p-12 shadow-[0_4px_28px_-8px_rgba(28,63,45,0.08)]">
        <div className="mb-6 flex items-center gap-2 text-xs font-semibold text-[#78867d] uppercase tracking-wider">
          <div className="w-5 h-5 rounded bg-[#195a47] flex items-center justify-center text-white text-[10px] font-bold">
            SN
          </div>
          <span>SyncNote · 公开分享文档</span>
        </div>

        {metadata && <h1 className="mb-6 text-2xl sm:text-3xl font-bold tracking-tight text-[#203d32]">{metadata.title}</h1>}
        {error && <p role="alert" className="mb-4 text-xs text-red-600 bg-red-50 p-2.5 rounded-lg border border-red-200">{error}</p>}
        {busy && <p className="text-xs text-[#78867d]">正在加载…</p>}

        {!doc && metadata?.hasPassword && (
          <form onSubmit={verify} className="flex flex-col gap-3 sm:flex-row mt-4">
            <input
              aria-label="分享密码"
              id="public-share-password"
              name="public-share-password"
              autoComplete="current-password"
              spellCheck={false}
              className="flex-1 rounded-lg border border-[#e2e8e1] px-3.5 py-2 text-sm outline-none focus:border-[#287d67] focus:ring-2 focus:ring-[#287d67]/15 text-[#203d32]"
              type="password"
              placeholder="请输入访问密码..."
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              disabled={busy}
              className="rounded-lg bg-[#195a47] hover:bg-[#124a39] px-5 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-50 transition-colors"
            >
              验证并查看
            </button>
          </form>
        )}

        {doc && (
          <>
            {metadata?.allowExport && (
              <div className="mb-6 flex flex-wrap gap-2.5 pb-4 border-b border-[#e2e8e1]">
                {['markdown', 'html', 'pdf', 'docx'].map((format) => (
                  <button
                    key={format}
                    className="rounded-lg border border-[#e2e8e1] bg-[#f7f9f5] hover:bg-[#e6f0e8] hover:border-[#287d6740] px-3 py-1.5 text-xs font-semibold text-[#195a47] transition-colors"
                    onClick={() => void exportFile(format)}
                  >
                    导出 {format === 'docx' ? 'Word' : format.toUpperCase()}
                  </button>
                ))}
              </div>
            )}

            <article
              className="break-words text-sm sm:text-base leading-relaxed text-[#203d32] font-normal"
              onCopy={metadata?.allowExport ? undefined : (event) => event.preventDefault()}
              onContextMenu={metadata?.allowExport ? undefined : (event) => event.preventDefault()}
            >
              {doc.contentAst?.content?.length ? (
                <ReadOnlyDocument ast={doc.contentAst} />
              ) : (
                <FormulaText text={doc.contentMd || '此文档暂无正文。'} />
              )}
            </article>

            {metadata?.permission === 'COMMENT' && (
              <section className="mt-10 border-t border-[#e2e8e1] pt-6" aria-label="分享讨论">
                <h2 className="mb-4 text-base font-bold text-[#203d32]">讨论与留言 ({comments.length})</h2>
                <div className="space-y-3 mb-6">
                  {comments.length === 0 ? (
                    <p className="text-xs text-[#78867d]">暂无留言，欢迎在此发表你的观点。</p>
                  ) : (
                    comments.map((item) => (
                      <div key={item.id} className="p-3 bg-[#f7f9f5] rounded-xl border border-[#e2e8e1] text-xs">
                        <span className="font-semibold text-[#195a47]">{item.authorName}</span>
                        <p className="mt-1 text-[#203d32] leading-relaxed">{item.content}</p>
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={submitComment} className="flex flex-col gap-2">
                  <textarea
                    aria-label="评论内容"
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    required
                    maxLength={10000}
                    placeholder="写下你的想法或提问..."
                    className="w-full rounded-xl border border-[#e2e8e1] p-3 text-xs outline-none focus:border-[#287d67] focus:ring-2 focus:ring-[#287d67]/15 text-[#203d32] resize-y min-h-[80px]"
                  />
                  <div className="flex justify-end">
                    <button
                      disabled={busy || !comment.trim()}
                      className="rounded-lg bg-[#195a47] hover:bg-[#124a39] px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50 transition-colors"
                    >
                      发表评论
                    </button>
                  </div>
                </form>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
