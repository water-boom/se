import React, { useState, useEffect } from 'react';
import { X, Copy, Check, Shield, Trash2, Key, Lock, UserPlus } from 'lucide-react';
import { AclItemDto, SharePermission, WorkspaceMemberDto } from '@syncnote/shared';
import { kbStore, DocShareItem } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { copyTextToClipboard } from '../../lib/clipboard';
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
  Switch,
} from '../ui';

export interface ShareModalProps {
  isOpen: boolean;
  docId: string;
  docTitle: string;
  isLocked?: boolean;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  isOpen,
  docId,
  docTitle,
  isLocked = false,
  onClose,
}) => {
  const [permission, setPermission] = useState<SharePermission>(SharePermission.READ);
  const [allowExport, setAllowExport] = useState<boolean>(true);
  const [disableCopy, setDisableCopy] = useState<boolean>(false);
  const [password, setPassword] = useState<string>('');
  const [expiresInDays, setExpiresInDays] = useState<number>(7);
  const [manualCopyToken, setManualCopyToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [shareList, setShareList] = useState<DocShareItem[]>(() => kbStore.getShares(docId));

  const [isRestricted, setIsRestricted] = useState<boolean>(
    () => Boolean(kbStore.findDoc(docId)?.isRestricted),
  );
  const [whitelist, setWhitelist] = useState<AclItemDto[]>([]);
  const [wsMembers, setWsMembers] = useState<WorkspaceMemberDto[]>(() => kbStore.getMembers());
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [selectedAclPerm, setSelectedAclPerm] = useState<'READ' | 'EDIT'>('READ');

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !docId) return;
    let active = true;
    setShareList(kbStore.getShares(docId));
    setIsRestricted(Boolean(kbStore.findDoc(docId)?.isRestricted));
    setWsMembers([...kbStore.getMembers()]);
    setError('');

    if (apiClient.getToken()) {
      setLoading(true);
      Promise.allSettled([
        kbStore.loadShares(docId),
        kbStore.getDocumentAcls(docId),
      ])
        .then(([shareRes, aclRes]) => {
          if (!active) return;
          const errors: string[] = [];
          if (shareRes.status === 'fulfilled') {
            setShareList([...shareRes.value]);
          } else {
            errors.push(
              `分享列表加载失败：${shareRes.reason instanceof Error ? shareRes.reason.message : '请稍后重试'}`,
            );
          }
          if (aclRes.status === 'fulfilled') {
            setIsRestricted(aclRes.value.isRestricted);
            setWhitelist(aclRes.value.whitelist);
          } else {
            errors.push(
              `访问白名单加载失败：${aclRes.reason instanceof Error ? aclRes.reason.message : '请稍后重试'}`,
            );
          }
          if (errors.length > 0) {
            setError(errors.join('；'));
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      setLoading(false);
    }

    return () => {
      active = false;
    };
  }, [isOpen, docId]);

  const handleSaveAcls = async (
    nextRestricted: boolean,
    nextList: Array<{ userId: string; permission: 'READ' | 'EDIT' }>,
  ) => {
    if (busy || isLocked) return;
    setBusy(true);
    setError('');
    try {
      const updated = await kbStore.setDocumentAcls(docId, nextRestricted, nextList);
      setIsRestricted(updated.isRestricted);
      setWhitelist(updated.whitelist);
      if (updated.isRestricted) {
        setShareList([]);
      }
    } catch (err) {
      setError(`更新访问权限失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRestrictedSwitch = (checked: boolean) => {
    void handleSaveAcls(
      checked,
      whitelist.map((w) => ({ userId: w.userId, permission: w.permission })),
    );
  };

  const handleAddWhitelistMember = () => {
    if (!selectedMemberId) return;
    const next = [
      ...whitelist
        .filter((w) => w.userId !== selectedMemberId)
        .map((w) => ({ userId: w.userId, permission: w.permission })),
      { userId: selectedMemberId, permission: selectedAclPerm },
    ];
    void handleSaveAcls(isRestricted, next).then(() => {
      setSelectedMemberId('');
    });
  };

  const handleRemoveWhitelistMember = (targetUserId: string) => {
    const next = whitelist
      .filter((w) => w.userId !== targetUserId)
      .map((w) => ({ userId: w.userId, permission: w.permission }));
    void handleSaveAcls(isRestricted, next);
  };

  const handleCreateShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || isRestricted || isLocked) return;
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

  const handleCopyLink = async (token: string) => {
    const url = `${window.location.origin}/share/${token}`;
    setManualCopyToken(null);
    const ok = await copyTextToClipboard(url);
    if (!ok) {
      setManualCopyToken(token);
      setError('复制链接失败，请检查浏览器剪贴板权限或手动复制');
      return;
    }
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

  const availableMembersToAdd = wsMembers.filter(
    (m) => !whitelist.some((w) => w.userId === m.userId),
  );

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
                className="rounded-md border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-400"
              >
                {error}
              </p>
            )}

            {/* Document ACL & Privacy Gate */}
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Lock size={13} className="text-accent" />
                    <span>仅限受权白名单成员访问（阻断继承）</span>
                  </div>
                  <p className="text-[11px] text-ink-muted">
                    开启后仅空间所有者、指定白名单协作者可访问此文档及其子文档，并自动禁用公开外链。
                  </p>
                </div>
                <Switch
                  checked={isRestricted}
                  disabled={busy || isLocked}
                  onCheckedChange={handleToggleRestrictedSwitch}
                  aria-label="切换文档受限权限门控"
                />
              </div>

              {availableMembersToAdd.length > 0 && (
                <div className="flex items-center gap-2 border-t border-line pt-3">
                  <Select value={selectedMemberId} onValueChange={setSelectedMemberId}>
                    <SelectTrigger className="h-8 flex-1 text-xs">
                      <SelectValue placeholder="选择空间成员加入访问白名单..." />
                    </SelectTrigger>
                    <SelectContent>
                      {availableMembersToAdd.map((m) => (
                        <SelectItem key={m.userId} value={m.userId}>
                          {m.username} ({m.email})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={selectedAclPerm}
                    onValueChange={(v) => setSelectedAclPerm(v as 'READ' | 'EDIT')}
                  >
                    <SelectTrigger className="h-8 w-24 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="READ">仅阅读</SelectItem>
                      <SelectItem value="EDIT">可编辑</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!selectedMemberId || busy || isLocked}
                    onClick={handleAddWhitelistMember}
                    className="h-8 gap-1 px-2.5 text-xs"
                  >
                    <UserPlus size={12} />
                    <span>授权</span>
                  </Button>
                </div>
              )}

              {whitelist.length > 0 && (
                <div className="space-y-1.5 border-t border-line pt-2.5">
                  {whitelist.map((entry) => (
                    <div
                      key={entry.userId}
                      className="flex items-center justify-between rounded-md bg-subtle/60 px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-ink">
                          {entry.username || entry.userId}
                        </span>
                        {entry.email && (
                          <span className="ml-1.5 text-[11px] text-ink-subtle">{entry.email}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={entry.permission === 'EDIT' ? 'accent' : 'neutral'}>
                          {entry.permission === 'EDIT' ? '可编辑' : '仅阅读'}
                        </Badge>
                        <button
                          type="button"
                          disabled={busy || isLocked}
                          onClick={() => handleRemoveWhitelistMember(entry.userId)}
                          className="text-ink-subtle hover:text-rose-600 dark:hover:text-rose-400"
                          aria-label={`将 ${entry.username || entry.userId} 移出白名单`}
                          title="移出白名单"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {isRestricted ? (
              <div className="rounded-lg border border-dashed border-line bg-surface px-4 py-5 text-center text-xs text-ink-muted">
                当前文档《{docTitle}》已启用私密受限模式，已禁用并自动回收全部公开外链分享。
              </div>
            ) : (
              <>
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

                    <Button type="submit" variant="accent" className="h-9 w-full" disabled={busy || isLocked}>
                      生成分享链接
                    </Button>
                  </form>
                </Card>

                {manualCopyToken && (
              <Input aria-label="手动复制分享链接" readOnly value={`${window.location.origin}/share/${manualCopyToken}`}
                onFocus={(event) => event.currentTarget.select()} />
            )}
            {/* Active Shares List */}
                <div>
                  <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
                    已创建的分享链接 ({shareList.length})
                  </h3>

                  {loading && shareList.length === 0 ? (
                    <div role="status" className="rounded-lg border border-dashed border-line bg-surface py-5 text-center text-xs text-ink-subtle">
                      正在加载分享链接…
                    </div>
                  ) : shareList.length === 0 ? (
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
                              className="text-ink-subtle hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                              aria-label={`撤销分享链接 ${share.shareToken}`}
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
              </>
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
};
