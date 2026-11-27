import React, { useState, useEffect } from 'react';
import { X, Copy, Check, Shield, Trash2, Key } from 'lucide-react';
import { SharePermission } from '@syncnote/shared';
import { kbStore, DocShareItem } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  Button,
  Card,
  Input,
  Badge,
  Checkbox,
  ScrollArea,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '../ui';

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
  const [disableCopy, setDisableCopy] = useState<boolean>(false);
  const [password, setPassword] = useState<string>('');
  const [expiresInDays, setExpiresInDays] = useState<number>(7);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [shareList, setShareList] = useState<DocShareItem[]>(() => kbStore.getShares(docId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen && docId) {
      let active = true;
      setShareList(kbStore.getShares(docId));
      setError('');
      if (apiClient.getToken()) {
        kbStore
          .loadShares(docId)
          .then((list) => {
            if (active) setShareList([...list]);
          })
          .catch((err) => {
            if (active) {
              setError(`获取分享列表失败：${err instanceof Error ? err.message : '请稍后重试'}`);
            }
          });
      }
      return () => {
        active = false;
      };
    }
  }, [isOpen, docId]);

  const handleCreateShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await kbStore.createShare(docId, permission, allowExport, password, expiresInDays, disableCopy);
      setShareList([...kbStore.getShares(docId)]);
      setPassword('');
    } catch (err) {
      setError(`创建分享失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    } finally {
      setBusy(false);
    }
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
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg overflow-hidden p-0">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2">
            <Shield size={16} className="text-accent" aria-hidden="true" />
            <DialogTitle className="text-sm font-semibold text-ink">
              分享与访问权限
            </DialogTitle>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="关闭分享设置">
            <X size={15} />
          </Button>
        </div>

        {/* Body */}
        <ScrollArea className="max-h-[78vh]">
          <div className="space-y-5 p-6">
            {error && (
              <p
                role="alert"
                className="rounded-md border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-500"
              >
                {error}
              </p>
            )}

            <p className="text-xs leading-relaxed text-ink-muted">
              为 <strong className="font-semibold text-ink">《{docTitle}》</strong> 生成受控外链，按需配置权限、口令及期限。
            </p>

            {/* Form Card */}
            <Card className="p-4">
              <form onSubmit={handleCreateShare} className="space-y-4">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink">访问权限</label>
                    <Select
                      value={permission}
                      onValueChange={(v) => setPermission(v as SharePermission)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={SharePermission.READ}>仅供阅读</SelectItem>
                        <SelectItem value={SharePermission.COMMENT}>允许发表评论</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink">有效期限</label>
                    <Select
                      value={String(expiresInDays)}
                      onValueChange={(v) => setExpiresInDays(Number(v))}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">1 天有效</SelectItem>
                        <SelectItem value="7">7 天有效（推荐）</SelectItem>
                        <SelectItem value="30">30 天有效</SelectItem>
                        <SelectItem value="0">永久有效</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="share-password"
                    className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-ink"
                  >
                    <Key size={12} className="text-ink-subtle" />
                    <span>访问密码（可选）</span>
                  </label>
                  <Input
                    type="password"
                    id="share-password"
                    name="share-password"
                    autoComplete="new-password"
                    spellCheck={false}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="留空即为免密公开访问"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2.5 border-t border-line pt-3 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center gap-2 select-none">
                    <Checkbox
                      checked={allowExport}
                      onCheckedChange={(c) => setAllowExport(Boolean(c))}
                    />
                    <span className="text-xs text-ink">允许访客下载与导出</span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-2 select-none">
                    <Checkbox
                      checked={disableCopy}
                      onCheckedChange={(c) => setDisableCopy(Boolean(c))}
                    />
                    <span className="text-xs text-ink">启用防复制与右键保护</span>
                  </label>
                </div>

                <Button type="submit" variant="accent" className="h-9 w-full" disabled={busy}>
                  生成分享链接
                </Button>
              </form>
            </Card>

            {/* Active Shares List */}
            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
                已创建的分享链接 ({shareList.length})
              </h3>

              {shareList.length === 0 ? (
                <div className="rounded-lg border border-dashed border-line bg-surface py-5 text-center text-xs text-ink-subtle">
                  暂无已创建的分享链接
                </div>
              ) : (
                <div className="space-y-2">
                  {shareList.map((share) => (
                    <div
                      key={share.id}
                      className="flex items-center justify-between rounded-lg border border-line bg-surface p-3 text-xs transition-colors hover:border-line-strong"
                    >
                      <div className="min-w-0 space-y-1 pr-2">
                        <div className="flex items-center gap-1.5 truncate font-mono-tabular text-[11px] font-semibold text-accent">
                          <span className="truncate">{share.shareToken}</span>
                          {share.hasPassword && <Badge variant="wip">密码保护</Badge>}
                          {!share.allowExport && <Badge variant="danger">禁止导出</Badge>}
                        </div>
                        <div className="flex items-center gap-3 text-[11px] text-ink-muted">
                          <span>
                            权限：{share.permission === SharePermission.COMMENT ? '可评论' : '仅查看'}
                          </span>
                          <span>
                            {share.expiresAt
                              ? `到期：${new Date(share.expiresAt).toLocaleDateString()}`
                              : '永久有效'}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleCopyLink(share.shareToken)}
                          className="h-7 px-2.5"
                        >
                          {copiedToken === share.shareToken ? (
                            <>
                              <Check size={12} className="text-status-ready" />
                              <span className="text-status-ready">已复制</span>
                            </>
                          ) : (
                            <>
                              <Copy size={12} />
                              <span>复制</span>
                            </>
                          )}
                        </Button>

                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleRevoke(share.id)}
                          disabled={busy}
                          className="text-ink-subtle hover:bg-rose-500/10 hover:text-rose-500"
                          title="撤销并销毁分享链接"
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
};
