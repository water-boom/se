import React, { useState, useEffect } from 'react';
import { X, Copy, Check, Shield, Trash2, Key } from 'lucide-react';
import { SharePermission } from '@syncnote/shared';
import { kbStore, DocShareItem } from '../../services/knowledgeBaseStore';

export interface ShareModalProps {
  isOpen: boolean;
  docId: string;
  docTitle: string;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  isOpen,
  docId,
  docTitle,
  onClose,
}) => {
  const [permission, setPermission] = useState<SharePermission>(SharePermission.READ);
  const [allowExport, setAllowExport] = useState<boolean>(true);
  const [password, setPassword] = useState<string>('');
  const [expiresInDays, setExpiresInDays] = useState<number>(7);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [shareList, setShareList] = useState<DocShareItem[]>(() => kbStore.getShares(docId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen && docId) {
      let active = true;
      setShareList([]);
      setError('');
      kbStore.loadShares(docId).then((list) => {
        if (active) setShareList([...list]);
      }).catch((err) => {
        if (active) setError(`获取分享列表失败：${err instanceof Error ? err.message : '请稍后重试'}`);
      });
      return () => { active = false; };
    }
  }, [isOpen, docId]);

  const shares = shareList;

  if (!isOpen) return null;

  const handleCreateShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await kbStore.createShare(docId, permission, allowExport, password, expiresInDays);
      setShareList([...kbStore.getShares(docId)]);
      setPassword('');
    } catch (err) {
      setError(`创建分享失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    } finally { setBusy(false); }
  };

  const handleCopyLink = (token: string) => {
    const url = `${window.location.origin}/share/${token}`;
    navigator.clipboard?.writeText?.(url);
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 2000);
  };

  const handleRevoke = async (shareId: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await kbStore.revokeShare(docId, shareId);
      setShareList([...kbStore.getShares(docId)]);
    } catch (err) {
      setError(`撤销分享失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    } finally { setBusy(false); }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm animate-in fade-in duration-150 overscroll-contain"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-modal-title"
        className="w-full max-w-lg bg-white rounded-2xl shadow-[0_20px_60px_-15px_rgba(28,63,45,0.22)] border border-[#e2e8e1] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e2e8e1]">
          <div className="flex items-center gap-2">
            <Shield size={16} className="text-[#287d67]" aria-hidden="true" />
            <h2 id="share-modal-title" className="text-sm font-semibold text-[#203d32]">分享文档</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭分享设置"
            className="p-1 hover:bg-[#e6f0e8] rounded-md text-[#78867d] hover:text-[#203d32] transition-colors duration-150"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5 overflow-y-auto max-h-[calc(85vh-120px)]">
          {error && <p role="alert" className="text-xs text-red-600 bg-red-50 p-2.5 rounded-lg border border-red-200">{error}</p>}
          <div className="text-xs text-[#78867d]">
            创建外部链接分享文档 <strong className="text-[#203d32]">&quot;{docTitle}&quot;</strong>。
            你可以按需设置访问密码、有效期限与导出权限。
          </div>

          {/* Form */}
          <form onSubmit={handleCreateShare} className="bg-[#f7f9f5] p-4 rounded-xl border border-[#e2e8e1] space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#203d32] mb-1">访问权限</label>
                <select
                  value={permission}
                  onChange={(e) => setPermission(e.target.value as SharePermission)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#e2e8e1] rounded-lg outline-none focus:border-[#287d67] text-[#203d32]"
                >
                  <option value={SharePermission.READ}>仅供阅读</option>
                  <option value={SharePermission.COMMENT}>允许发表评论</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#203d32] mb-1">有效期</label>
                <select
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#e2e8e1] rounded-lg outline-none focus:border-[#287d67] text-[#203d32]"
                >
                  <option value={1}>1 天有效</option>
                  <option value={7}>7 天有效 (推荐)</option>
                  <option value={30}>30 天有效</option>
                  <option value={0}>永久有效</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 items-center">
              <div>
                <label className="block text-xs font-semibold text-[#203d32] mb-1 flex items-center gap-1">
                  <Key size={12} className="text-[#78867d]" />
                  <span>访问密码 (可选)</span>
                </label>
                <input
                  type="password"
                  id="share-password"
                  name="share-password"
                  autoComplete="new-password"
                  spellCheck={false}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="留空即为免密公开"
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#e2e8e1] rounded-lg outline-none focus:border-[#287d67] text-[#203d32]"
                />
              </div>

              <div className="pt-4">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allowExport}
                    onChange={(e) => setAllowExport(e.target.checked)}
                    className="w-4 h-4 text-[#287d67] rounded border-[#e2e8e1] focus:ring-[#287d67]"
                  />
                  <span className="text-xs text-[#203d32] font-medium">允许访客下载或导出</span>
                </label>
                <p className="text-[11px] text-[#78867d] mt-0.5">未开启时，访客只能在线浏览，无法下载 Markdown 或 PDF 文件</p>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2 bg-[#195a47] text-white rounded-lg text-xs font-semibold hover:bg-[#124a39] disabled:opacity-40 transition-colors duration-150 shadow-sm"
            >
              创建分享链接
            </button>
          </form>

          {/* Active Shares List */}
          <div>
            <h3 className="text-xs font-semibold text-[#78867d] uppercase tracking-wider mb-2">
              已创建的分享链接 ({shares.length})
            </h3>

            {shares.length === 0 ? (
              <div className="text-xs text-[#78867d] py-5 text-center border border-dashed border-[#e2e8e1] rounded-xl bg-[#f7f9f5]/50">
                暂无已创建的分享链接
              </div>
            ) : (
              <div className="space-y-2">
                {shares.map((share) => (
                  <div
                    key={share.id}
                    className="p-3 bg-white border border-[#e2e8e1] rounded-xl flex items-center justify-between text-xs hover:border-[#287d6740] transition-colors shadow-2xs"
                  >
                    <div className="space-y-1 min-w-0 pr-2">
                      <div className="flex items-center gap-2 font-mono text-[11px] text-[#195a47] font-semibold truncate">
                        <span>{share.shareToken}</span>
                        {share.hasPassword && (
                          <span className="px-1.5 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded text-[10px] font-sans">
                            密码保护
                          </span>
                        )}
                        {!share.allowExport && (
                          <span className="px-1.5 py-0.5 bg-rose-50 text-rose-600 border border-rose-200 rounded text-[10px] font-sans">
                            禁止下载导出
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#78867d] flex items-center gap-3">
                        <span>权限: {share.permission === SharePermission.COMMENT ? '可评论' : '仅查看'}</span>
                        <span>
                          {share.expiresAt
                            ? `到期: ${new Date(share.expiresAt).toLocaleDateString()}`
                            : '永久有效'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyLink(share.shareToken)}
                        className="px-2.5 py-1 bg-[#e6f0e8] hover:bg-[#dceddf] rounded-md text-[#195a47] font-medium flex items-center gap-1 transition-colors"
                        title="复制分享链接"
                      >
                        {copiedToken === share.shareToken ? (
                          <>
                            <Check size={12} className="text-emerald-600" />
                            <span className="text-emerald-600">已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy size={12} />
                            <span>复制</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRevoke(share.id)}
                        disabled={busy}
                        className="p-1 hover:bg-rose-50 rounded-md text-[#78867d] hover:text-rose-600 transition-colors"
                        title="删除并失效此链接"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-[#e2e8e1] bg-[#f7f9f5] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs text-[#203d32] font-medium hover:bg-[#e6f0e8] rounded-lg transition-colors"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
