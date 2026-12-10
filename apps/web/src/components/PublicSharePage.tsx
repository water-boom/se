import { FormEvent, useEffect, useId, useState } from 'react';
import { Check, Lock, MessageSquare, RefreshCw, RotateCcw, Send } from 'lucide-react';
import {
  AttachmentDto,
  CommentDto,
  DocumentDetailResponse,
  PublicShareMetadata,
} from '@syncnote/shared';
import {
  addShareComment,
  getShareAttachmentUrl,
  getShareComments,
  getShareMetadata,
  hasImageInAst,
  listShareAttachments,
  openShare,
  refreshShareImages,
  resolveShareComment,
  shareHeaders,
} from '../services/publicShare';
import { API_BASE_URL } from '../services/apiClient';
import { ReadOnlyDocument } from './Editor/ReadOnlyDocument';
import { FormulaText } from './Editor/FormulaText';
import { BrandMark } from './BrandMark';
import { formatApiErrorMessage } from '../lib/errorMessage';

function formatCommentTime(iso?: string): string {
  if (!iso) return '';
  const ts = new Date(iso);
  if (Number.isNaN(ts.getTime())) return '';
  return ts.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function PublicSharePage({ token }: { token: string }) {
  const [metadata, setMetadata] = useState<PublicShareMetadata | null>(null);
  const [doc, setDoc] = useState<DocumentDetailResponse | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [initialLoading, setInitialLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);
  const [loadRetry, setLoadRetry] = useState(0);
  const [comments, setComments] = useState<CommentDto[]>([]);
  const [comment, setComment] = useState('');
  const [guestName, setGuestName] = useState('');
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [busyCommentId, setBusyCommentId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<AttachmentDto[]>([]);
  const guestInputId = useId();
  const commentTextareaId = useId();
  const replyInputId = useId();

  useEffect(() => {
    if (!doc) return;
    let active = true;
    setReplyingToId(null);
    setReplyDraft('');
    setComments([]);
    setAttachments([]);
    if (metadata?.permission === 'COMMENT') {
      void getShareComments(token, doc.id).then(list => { if (active) setComments(list); })
        .catch((err) => { if (active) setError(formatApiErrorMessage(err, '读取评论失败')); });
    }
    if (metadata?.allowExport) {
      void listShareAttachments(token, doc.id).then(list => { if (active) setAttachments(list); })
        .catch((err) => { if (active) setError(formatApiErrorMessage(err, '读取附件失败')); });
    }
    if (hasImageInAst(doc.contentAst)) {
      void refreshShareImages(token, doc.contentAst).then(ast => {
        if (active) setDoc(current => current ? { ...current, contentAst: ast } : current);
      }).catch(() => {});
    }
    return () => { active = false; };
  }, [doc?.id, token, metadata?.permission, metadata?.allowExport]);

  const submitComment = async (event: FormEvent) => {
    event.preventDefault();
    if (!doc || !comment.trim() || submittingComment) return;
    setSubmittingComment(true);
    setError('');
    try {
      await addShareComment(token, doc.id, comment.trim(), guestName.trim() || undefined);
      setComment('');
      setComments(await getShareComments(token, doc.id));
    }
    catch (err) { setError(formatApiErrorMessage(err, '评论提交失败，请稍后重试')); }
    finally { setSubmittingComment(false); }
  };

  const submitReply = async (event: FormEvent, parentId: string) => {
    event.preventDefault();
    const content = replyDraft.trim();
    if (!doc || !content || busyCommentId) return;
    setBusyCommentId(parentId);
    setError('');
    try {
      await addShareComment(token, doc.id, content, guestName.trim() || undefined, parentId);
      setReplyDraft('');
      setReplyingToId(null);
      setComments(await getShareComments(token, doc.id));
    } catch (err) {
      setError(formatApiErrorMessage(err, '回复提交失败，请稍后重试'));
    } finally {
      setBusyCommentId(null);
    }
  };

  const toggleCommentResolve = async (item: CommentDto) => {
    if (!doc || busyCommentId) return;
    setBusyCommentId(item.id);
    setError('');
    try {
      await resolveShareComment(token, item.id, !item.isResolved);
      setComments(await getShareComments(token, doc.id));
    } catch (err) {
      setError(formatApiErrorMessage(err, '更新评论状态失败，请稍后重试'));
    } finally {
      setBusyCommentId(null);
    }
  };

  const downloadAttachment = async (file: AttachmentDto) => {
    try {
      const link = document.createElement('a');
      link.href = await getShareAttachmentUrl(token, file.id);
      link.download = file.filename;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    } catch (err) {
      setError(formatApiErrorMessage(err, '下载附件失败'));
    }
  };

  const exportFile = async (format: string) => {
    if (!doc || exportingFormat) return;
    setExportingFormat(format);
    setError('');
    try {
      const response = await fetch(`${API_BASE_URL}/documents/${encodeURIComponent(doc.id)}/export?format=${format}`, { headers: shareHeaders(token) });
      if (!response.ok) {
        let message = response.status === 429 ? '操作过于频繁，请稍后重试' : '导出失败或分享权限已失效';
        try {
          const payload = await response.json();
          if (payload?.message) {
            message = Array.isArray(payload.message) ? payload.message.join('；') : String(payload.message);
          }
        } catch {}
        throw new Error(message);
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `${doc.title || 'noter-share-doc'}.${format === 'markdown' ? 'md' : format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(formatApiErrorMessage(err, '导出失败'));
    } finally {
      setExportingFormat(null);
    }
  };

  useEffect(() => {
    let active = true;
    setInitialLoading(true);
    setError('');
    getShareMetadata(token).then(async (meta) => {
      if (!active) return;
      setMetadata(meta);
      if (!meta.hasPassword) {
        const document = await openShare(token);
        if (active) setDoc(document);
      }
    }).catch((err) => { if (active) setError(formatApiErrorMessage(err, '分享链接无法访问')); })
      .finally(() => { if (active) setInitialLoading(false); });
    return () => { active = false; };
  }, [token, loadRetry]);

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (verifying) return;
    setVerifying(true);
    setError('');
    try { setDoc(await openShare(token, password)); setPassword(''); }
    catch (err) { setError(formatApiErrorMessage(err, '验证失败')); }
    finally { setVerifying(false); }
  };

  const protectCopy = Boolean(metadata?.disableCopy || !metadata?.allowExport);

  return (
    <main className="noter-share-print min-h-screen bg-[var(--nt-surface)] px-4 py-12 flex flex-col items-center">
      <div className="w-full max-w-3xl rounded-2xl border border-[var(--nt-line)] bg-[var(--nt-canvas)] p-8 sm:p-12 shadow-[var(--nt-shadow)]">
        <div className="print:hidden mb-6 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-ink-muted uppercase tracking-wider">
          <div className="flex items-center gap-2.5">
            <BrandMark className="h-5 w-5" />
            <span>Noter · 公开分享文稿</span>
          </div>
          {protectCopy && doc && (
            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-normal normal-case tracking-normal text-ink-subtle">
              <Lock size={11} />
              <span>已启用只读防复制保护</span>
            </span>
          )}
        </div>

        {metadata && <h1 className="mb-6 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--nt-ink)]">{metadata.title || '无标题分享文稿'}</h1>}
        {error && (
          <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-400">
            <span>{error}</span>
            {!metadata && !initialLoading && (
              <button
                type="button"
                onClick={() => setLoadRetry((n) => n + 1)}
                className="inline-flex shrink-0 items-center gap-1 rounded border border-rose-500/30 px-2 py-0.5 text-[11px] font-medium hover:bg-rose-500/15"
              >
                <RefreshCw size={11} />
                <span>重试</span>
              </button>
            )}
          </div>
        )}
        {initialLoading && <p role="status" aria-live="polite" className="text-xs text-[var(--nt-subtle)]">正在加载…</p>}

        {!doc && !initialLoading && metadata?.hasPassword && (
          <form onSubmit={verify} className="flex flex-col gap-3 sm:flex-row mt-4">
            <input
              aria-label="分享密码"
              id="public-share-password"
              name="public-share-password"
              autoComplete="current-password"
              spellCheck={false}
              className="nt-input flex-1 px-3.5 py-2 text-sm"
              type="password"
              placeholder="请输入访问密码..."
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              disabled={verifying}
              className="rounded-lg bg-[var(--nt-accent-btn)] hover:bg-[var(--nt-accent-btn-hover)] px-5 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-50 transition-colors"
            >
              {verifying ? '验证中…' : '验证并查看'}
            </button>
          </form>
        )}

        {doc && (
          <>
            {metadata?.allowExport && (
              <div className="print:hidden mb-6 flex flex-wrap gap-2.5 pb-4 border-b border-[var(--nt-line)]">
                <button type="button" className="nt-btn" onClick={() => window.print()}>打印文档</button>
                {['markdown', 'html', 'pdf', 'docx'].map((format) => {
                  const isBusy = exportingFormat === format;
                  const label = format === 'docx' ? 'Word' : format.toUpperCase();
                  return (
                    <button
                      key={format}
                      type="button"
                      disabled={exportingFormat !== null}
                      className="rounded-lg border border-[var(--nt-line)] bg-[var(--nt-surface)] hover:bg-[var(--nt-accent-soft)] hover:border-[var(--nt-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--nt-ink)] hover:text-[var(--nt-accent)] disabled:opacity-50 transition-colors"
                      onClick={() => void exportFile(format)}
                    >
                      {isBusy ? `正在导出 ${label}…` : `导出 ${label}`}
                    </button>
                  );
                })}
              </div>
            )}

            <article
              data-share-print-allowed={Boolean(metadata?.allowExport)}
              className={`break-words text-sm sm:text-base leading-relaxed text-[var(--nt-ink)] font-normal ${protectCopy ? 'select-none' : ''}`}
              onCopy={protectCopy ? (event) => event.preventDefault() : undefined}
              onContextMenu={protectCopy ? (event) => event.preventDefault() : undefined}
            >
              {doc.contentAst?.content?.length ? (
                <ReadOnlyDocument ast={doc.contentAst} />
              ) : (
                <FormulaText text={doc.contentMd || '此文档暂无正文。'} />
              )}
            </article>

            {metadata?.allowExport && attachments.length > 0 && (
              <section className="print:hidden mt-6" aria-label="分享附件">
                <h2 className="mb-2 text-sm font-semibold">文档附件</h2>
                <ul className="space-y-1">
                  {attachments.map((file) => (
                    <li key={file.id}>
                      <button type="button" className="text-sm underline" onClick={() => void downloadAttachment(file)}>
                        下载 {file.filename}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {metadata?.permission === 'COMMENT' && (
              <section className="print:hidden mt-10 border-t border-[var(--nt-line)] pt-6" aria-label="分享讨论">
                <h2 className="mb-4 text-base font-bold text-[var(--nt-ink)]">讨论与留言 ({comments.length})</h2>
                <div className="space-y-3 mb-6">
                  {comments.length === 0 ? (
                    <p className="text-xs text-[var(--nt-muted)]">暂无留言，欢迎在此发表你的观点。</p>
                  ) : (
                    comments.map((item) => (
                      <div key={item.id} className="p-3 bg-[var(--nt-surface)] rounded-xl border border-[var(--nt-line)] text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-semibold text-[var(--nt-accent)] truncate">
                              {item.authorName || item.guestName || '外链访客'}
                            </span>
                            {item.isGuest && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--nt-accent-soft)] text-[var(--nt-accent)] text-[10px]">
                                外部访客
                              </span>
                            )}
                            {item.isResolved && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-medium">
                                <Check size={10} />
                                <span>已解决</span>
                              </span>
                            )}
                          </div>
                          {item.createdAt && (
                            <span className="font-mono-tabular text-[10.5px] text-ink-subtle shrink-0">
                              {formatCommentTime(item.createdAt)}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 text-[var(--nt-ink)] leading-relaxed whitespace-pre-wrap">{item.content}</p>
                        {item.replies && item.replies.length > 0 && (
                          <div className="mt-2.5 space-y-2 border-l-2 border-line pl-3">
                            {item.replies.map((reply) => (
                              <div key={reply.id} className="text-[11.5px]">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-ink">
                                    {reply.authorName || reply.guestName || '协作者'}
                                  </span>
                                  {reply.createdAt && (
                                    <span className="font-mono-tabular text-[10px] text-ink-subtle">
                                      {formatCommentTime(reply.createdAt)}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-ink-muted whitespace-pre-wrap">{reply.content}</p>
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-[var(--nt-line)] pt-2">
                          <button
                            type="button"
                            aria-expanded={replyingToId === item.id}
                            disabled={busyCommentId === item.id}
                            onClick={() => {
                              setReplyingToId((prev) => (prev === item.id ? null : item.id));
                              setReplyDraft('');
                            }}
                            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)] disabled:opacity-50"
                          >
                            <MessageSquare size={11} />
                            <span>{replyingToId === item.id ? '收起回复' : '回复'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyCommentId === item.id}
                            onClick={() => void toggleCommentResolve(item)}
                            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[var(--nt-accent)] hover:bg-[var(--nt-accent-soft)] disabled:opacity-50"
                          >
                            {item.isResolved ? <RotateCcw size={11} /> : <Check size={11} />}
                            <span>{item.isResolved ? '重新打开' : '标记解决'}</span>
                          </button>
                        </div>
                        {replyingToId === item.id && (
                          <form
                            onSubmit={(e) => void submitReply(e, item.id)}
                            className="mt-2 flex items-center gap-2 border-t border-[var(--nt-line)] pt-2"
                          >
                            <label htmlFor={`${replyInputId}-${item.id}`} className="sr-only">
                              回复 {item.authorName || item.guestName || '外链访客'}
                            </label>
                            <input
                              id={`${replyInputId}-${item.id}`}
                              type="text"
                              value={replyDraft}
                              onChange={(e) => setReplyDraft(e.target.value)}
                              maxLength={10000}
                              placeholder="输入回复内容…"
                              className="nt-input flex-1 px-2.5 py-1.5 text-xs"
                              required
                            />
                            <button
                              type="submit"
                              disabled={busyCommentId === item.id || !replyDraft.trim()}
                              className="inline-flex items-center gap-1 rounded-md bg-[var(--nt-accent-btn)] hover:bg-[var(--nt-accent-btn-hover)] px-2.5 py-1.5 text-[11px] font-medium text-white disabled:opacity-50"
                            >
                              <Send size={11} />
                              <span>{busyCommentId === item.id ? '发送中…' : '发送'}</span>
                            </button>
                          </form>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={submitComment} className="flex flex-col gap-2">
                  <div className="flex flex-col gap-1">
                    <label htmlFor={guestInputId} className="text-[11px] font-medium text-[var(--nt-muted)]">
                      访客昵称（可选）
                    </label>
                    <input
                      id={guestInputId}
                      type="text"
                      maxLength={50}
                      value={guestName}
                      onChange={(event) => setGuestName(event.target.value)}
                      placeholder="默认显示为外链访客"
                      className="nt-input w-full sm:w-64 px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor={commentTextareaId} className="text-[11px] font-medium text-[var(--nt-muted)]">
                      评论内容
                    </label>
                    <textarea
                      id={commentTextareaId}
                      value={comment}
                      onChange={(event) => setComment(event.target.value)}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'Enter' &&
                          (e.ctrlKey || e.metaKey) &&
                          !e.nativeEvent.isComposing &&
                          e.keyCode !== 229
                        ) {
                          e.preventDefault();
                          e.currentTarget.form?.requestSubmit();
                        }
                      }}
                      required
                      maxLength={10000}
                      placeholder="写下你的想法或提问..."
                      className="nt-input w-full rounded-xl p-3 text-xs resize-y min-h-[80px]"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submittingComment || !comment.trim()}
                      className="rounded-lg bg-[var(--nt-accent-btn)] hover:bg-[var(--nt-accent-btn-hover)] px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50 transition-colors"
                    >
                      {submittingComment ? '正在提交…' : '发表评论'}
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
