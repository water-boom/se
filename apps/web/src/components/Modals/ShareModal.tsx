import React, { useState, useEffect } from 'react';
import {
  X,
  Copy,
  Check,
  Shield,
  Trash2,
  Key,
  Lock,
  UserPlus,
  ExternalLink,
  Link2,
  FileText,
  Globe,
} from 'lucide-react';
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
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from '../ui';

export function buildShareUrl(token: string, origin?: string): string {
  const resolvedOrigin = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  return `${resolvedOrigin}/share/${token}`;
}

export function buildShareSnippet(
  docTitle: string,
  share: Pick<
    DocShareItem,
    'shareToken' | 'permission' | 'allowExport' | 'expiresAt' | 'hasPassword'
  > & {
    includeChildren?: boolean;
  },
  origin?: string,
): string {
  const url = buildShareUrl(share.shareToken, origin);
  const modeLabel = share.includeChildren ? '目录级帮助中心外链分享' : '团队文档外链分享';
  const permLabel = share.permission === SharePermission.COMMENT ? '阅读与评论' : '仅阅读';
  const exportLabel = share.allowExport ? '允许导出' : '禁止导出';
  const expiryLabel = share.expiresAt
    ? `${new Date(share.expiresAt).toLocaleDateString()} 到期`
    : '永久有效';
  const passwordNote = share.hasPassword ? '\n访问提示：已设置访问密码，请向分享人获取口令' : '';
  return `《${docTitle}》${modeLabel}\n链接：${url}\n权限：${permLabel} · ${exportLabel} · ${expiryLabel}${passwordNote}`;
}

export interface ShareModalProps {
  isOpen: boolean;
  docId: string;
  docTitle: string;
  isLocked?: boolean;
  onRestrictionChanged?: () => void;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  isOpen,
  docId,
  docTitle,
  isLocked = false,
  onRestrictionChanged,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'shares' | 'acl'>('shares');
  const [permission, setPermission] = useState<SharePermission>(SharePermission.READ);
  const [allowExport, setAllowExport] = useState<boolean>(true);
  const [disableCopy, setDisableCopy] = useState<boolean>(false);
  const [includeChildren, setIncludeChildren] = useState<boolean>(false);
  const [password, setPassword] = useState<string>('');
  const [expiresInDays, setExpiresInDays] = useState<number>(7);
  const [manualCopyToken, setManualCopyToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [copiedSnippetToken, setCopiedSnippetToken] = useState<string | null>(null);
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
    setIncludeChildren(false);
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
      onRestrictionChanged?.();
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
      await kbStore.createShare(
        docId,
        permission,
        allowExport,
        password,
        expiresInDays,
        disableCopy,
        includeChildren,
      );
      setShareList([...kbStore.getShares(docId)]);
      setPassword('');
    } catch (err) {
      setError(`创建分享失败：${err instanceof Error ? err.message : '请稍后重试'}`);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyLink = async (token: string) => {
    const url = buildShareUrl(token);
    setError('');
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

  const handleCopySnippet = async (share: DocShareItem) => {
    setError('');
    setManualCopyToken(null);
    const ok = await copyTextToClipboard(buildShareSnippet(docTitle, share));
    if (!ok) {
      setManualCopyToken(share.shareToken);
      setError('复制分享文案失败，请检查浏览器剪贴板权限或手动复制链接');
      return;
    }
    setCopiedSnippetToken(share.shareToken);
    setTimeout(() => setCopiedSnippetToken(null), 2000);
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
      <DialogContent className="max-w-xl overflow-hidden p-0">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Shield size={16} className="shrink-0 text-accent" aria-hidden="true" />
              <DialogTitle className="truncate text-sm font-semibold text-ink">
                分享与访问权限
              </DialogTitle>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-ink-muted">
              目标文档：《{docTitle}》
              {isRestricted ? ' · 受限白名单模式' : ' · 空间成员可访问'}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="关闭分享设置"
          >
            <X size={15} />
          </Button>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as 'shares' | 'acl')}
          className="flex flex-col"
        >
          <TabsList
            aria-label="分享与权限视图切换"
            className="flex w-full justify-start gap-2 overflow-x-auto rounded-none border-0 border-b border-line bg-surface px-6 p-0"
          >
            <TabsTrigger
              value="shares"
              className="rounded-none border-b-2 border-transparent px-2 py-2.5 text-xs font-medium text-ink-muted data-[state=active]:border-accent data-[state=active]:bg-transparent data-[state=active]:text-ink data-[state=active]:shadow-none"
            >
              <Globe size={13} aria-hidden="true" />
              <span>外部链接分享</span>
              <Badge variant={isRestricted ? 'neutral' : 'accent'} className="px-1.5 py-0 text-[10px]">
                {shareList.length}
              </Badge>
            </TabsTrigger>
            <TabsTrigger
              value="acl"
              className="rounded-none border-b-2 border-transparent px-2 py-2.5 text-xs font-medium text-ink-muted data-[state=active]:border-accent data-[state=active]:bg-transparent data-[state=active]:text-ink data-[state=active]:shadow-none"
            >
              <Lock size={13} aria-hidden="true" />
              <span>团队权限白名单</span>
              <Badge variant={isRestricted ? 'accent' : 'neutral'} className="px-1.5 py-0 text-[10px]">
                {whitelist.length}
              </Badge>
            </TabsTrigger>
          </TabsList>

          {/* Body */}
          <ScrollArea className="max-h-[72vh] overscroll-contain">
            <div className="space-y-4 p-6">
              {error && (
                <p
                  role="alert"
                  className="rounded-md border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-400"
                >
                  {error}
                </p>
              )}

              {isLocked && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300"
                >
                  <Lock size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>
                    当前文档已定稿锁定：禁止新建外链或调整受限模式与白名单成员；已有外链仍可复制、预览或撤销。
                  </span>
                </div>
              )}

              <TabsContent value="shares" className="mt-0 space-y-4">
                {isRestricted ? (
                  <Card className="space-y-3 border-dashed p-5 text-center">
                    <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-subtle text-accent">
                      <Lock size={16} aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-ink">
                        当前文档处于“仅白名单受限”状态
                      </p>
                      <p className="text-xs leading-relaxed text-ink-muted">
                        《{docTitle}》已阻断空间继承并自动禁用全部公开外链分享。如需向外部分享，请先在“团队权限白名单”标签页取消受限门控。
                      </p>
                    </div>
                    <div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setActiveTab('acl')}
                      >
                        前往调整访问边界
                      </Button>
                    </div>
                  </Card>
                ) : (
                  <>
                    {/* Form Card */}
                    <Card className="p-4">
                      <form onSubmit={handleCreateShare} className="space-y-4">
                        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                          <div>
                            <label
                              htmlFor="share-permission"
                              className="mb-1.5 block text-xs font-medium text-ink"
                            >
                              访问权限
                            </label>
                            <Select
                              value={permission}
                              disabled={busy || isLocked}
                              onValueChange={(v) => setPermission(v as SharePermission)}
                            >
                              <SelectTrigger id="share-permission">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={SharePermission.READ}>仅供阅读</SelectItem>
                                <SelectItem value={SharePermission.COMMENT}>允许发表评论</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>

                          <div>
                            <label
                              htmlFor="share-expires"
                              className="mb-1.5 block text-xs font-medium text-ink"
                            >
                              有效期限
                            </label>
                            <Select
                              value={String(expiresInDays)}
                              disabled={busy || isLocked}
                              onValueChange={(v) => setExpiresInDays(Number(v))}
                            >
                              <SelectTrigger id="share-expires">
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
                            <Key size={12} className="text-ink-subtle" aria-hidden="true" />
                            <span>访问密码（可选）</span>
                          </label>
                          <Input
                            type="password"
                            id="share-password"
                            name="share-password"
                            autoComplete="new-password"
                            autoCorrect="off"
                            spellCheck={false}
                            disabled={busy || isLocked}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="留空即为免密公开访问"
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 border-t border-line pt-3 sm:grid-cols-2">
                          <label
                            htmlFor="share-allow-export"
                            className="flex cursor-pointer items-center gap-2 select-none"
                          >
                            <Checkbox
                              id="share-allow-export"
                              disabled={busy || isLocked}
                              checked={allowExport}
                              onCheckedChange={(c) => setAllowExport(Boolean(c))}
                            />
                            <span className="text-xs text-ink">允许访客下载与导出</span>
                          </label>

                          <label
                            htmlFor="share-disable-copy"
                            className="flex cursor-pointer items-center gap-2 select-none"
                          >
                            <Checkbox
                              id="share-disable-copy"
                              disabled={busy || isLocked}
                              checked={disableCopy}
                              onCheckedChange={(c) => setDisableCopy(Boolean(c))}
                            />
                            <span className="text-xs text-ink">启用防复制与右键保护</span>
                          </label>
                        </div>

                        <div className="rounded-md border border-line bg-subtle/40 p-2.5">
                          <label
                            htmlFor="share-include-children"
                            className="flex cursor-pointer items-start gap-2 select-none"
                          >
                            <Checkbox
                              id="share-include-children"
                              className="mt-0.5"
                              disabled={busy || isLocked}
                              checked={includeChildren}
                              onCheckedChange={(c) => setIncludeChildren(Boolean(c))}
                            />
                            <div className="space-y-0.5">
                              <span className="block text-xs font-medium text-ink">
                                发布为目录帮助中心（包含非受限子章节）
                              </span>
                              <span className="block text-[11px] leading-relaxed text-ink-muted">
                                开启后访客可通过左侧目录浏览该章节下的公开子页，受限与已删除子页将自动过滤
                              </span>
                            </div>
                          </label>
                        </div>

                        <Button
                          type="submit"
                          variant="accent"
                          className="h-9 w-full"
                          disabled={busy || isLocked}
                        >
                          生成分享链接
                        </Button>
                      </form>
                    </Card>

                    {manualCopyToken && (
                      <div className="space-y-1">
                        <label
                          htmlFor="manual-copy-share-url"
                          className="block text-[11px] font-medium text-ink-muted"
                        >
                          手动复制分享链接
                        </label>
                        <Input
                          id="manual-copy-share-url"
                          aria-label="手动复制分享链接"
                          readOnly
                          autoCorrect="off"
                          spellCheck={false}
                          value={buildShareUrl(manualCopyToken)}
                          onFocus={(event) => event.currentTarget.select()}
                        />
                      </div>
                    )}

                    {/* Active Shares List */}
                    <div>
                      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
                        已创建的分享链接 ({shareList.length})
                      </h3>

                      {loading && shareList.length === 0 ? (
                        <div
                          role="status"
                          className="rounded-lg border border-dashed border-line bg-surface py-5 text-center text-xs text-ink-subtle"
                        >
                          正在加载分享链接…
                        </div>
                      ) : shareList.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-line bg-surface py-5 text-center text-xs text-ink-subtle">
                          暂无已创建的分享链接，填写上方参数即可生成
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {shareList.map((share) => {
                            const fullUrl = buildShareUrl(share.shareToken);
                            return (
                              <div
                                key={share.id}
                                className="space-y-2.5 rounded-lg border border-line bg-surface p-3 text-xs transition-colors hover:border-line-strong"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <Badge variant="neutral">
                                        {share.permission === SharePermission.COMMENT
                                          ? '可评论'
                                          : '仅查看'}
                                      </Badge>
                                      {share.includeChildren && (
                                        <Badge variant="accent">目录站点 · 帮助中心</Badge>
                                      )}
                                      {share.hasPassword && <Badge variant="wip">密码保护</Badge>}
                                      {!share.allowExport && <Badge variant="danger">禁止导出</Badge>}
                                      {share.disableCopy && <Badge variant="neutral">防复制</Badge>}
                                      <span className="text-[11px] text-ink-muted">
                                        {share.expiresAt
                                          ? `到期：${new Date(share.expiresAt).toLocaleDateString()}`
                                          : '永久有效'}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 rounded bg-subtle/70 px-2 py-1 font-mono-tabular text-[11px] text-ink-muted">
                                      <Link2 size={11} className="shrink-0 text-accent" aria-hidden="true" />
                                      <span className="truncate" title={fullUrl}>
                                        {fullUrl}
                                      </span>
                                    </div>
                                  </div>

                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    onClick={() => handleRevoke(share.id)}
                                    disabled={busy}
                                    className="shrink-0 text-ink-subtle hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                                    aria-label={`撤销分享链接 ${share.shareToken}`}
                                    title="撤销并销毁分享链接"
                                  >
                                    <Trash2 size={13} />
                                  </Button>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleCopyLink(share.shareToken)}
                                    className="h-7 px-2.5 text-[11.5px]"
                                  >
                                    {copiedToken === share.shareToken ? (
                                      <>
                                        <Check size={12} className="text-status-ready" />
                                        <span className="text-status-ready">已复制链接</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy size={12} />
                                        <span>复制链接</span>
                                      </>
                                    )}
                                  </Button>

                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleCopySnippet(share)}
                                    className="h-7 px-2.5 text-[11.5px]"
                                  >
                                    {copiedSnippetToken === share.shareToken ? (
                                      <>
                                        <Check size={12} className="text-status-ready" />
                                        <span className="text-status-ready">已复制文案</span>
                                      </>
                                    ) : (
                                      <>
                                        <FileText size={12} />
                                        <span>复制分享文案</span>
                                      </>
                                    )}
                                  </Button>

                                  <a
                                    href={`/share/${encodeURIComponent(share.shareToken)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-surface px-2.5 text-[11.5px] font-medium text-ink transition-colors hover:bg-subtle"
                                  >
                                    <ExternalLink size={12} aria-hidden="true" />
                                    <span>新窗口预览</span>
                                  </a>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </TabsContent>

              <TabsContent value="acl" className="mt-0 space-y-4">
                <Card className="space-y-3.5 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <Lock size={13} className="text-accent" aria-hidden="true" />
                        <span>仅限受权白名单成员访问（阻断继承）</span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-ink-muted">
                        开启后仅空间所有者、边界创建者及下方白名单协作者可访问此文档及其子文档，并自动禁用公开外链。
                      </p>
                    </div>
                    <Switch
                      checked={isRestricted}
                      disabled={busy || isLocked}
                      onCheckedChange={handleToggleRestrictedSwitch}
                      aria-label="切换文档受限权限门控"
                    />
                  </div>

                  {availableMembersToAdd.length > 0 ? (
                    <div className="space-y-2 border-t border-line pt-3">
                      <span className="block text-[11px] font-medium text-ink-muted">
                        添加团队协作者白名单
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          value={selectedMemberId}
                          disabled={busy || isLocked}
                          onValueChange={setSelectedMemberId}
                        >
                          <SelectTrigger
                            aria-label="选择空间成员加入访问白名单"
                            className="h-8 min-w-[180px] flex-1 text-xs"
                          >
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
                          disabled={busy || isLocked}
                          onValueChange={(v) => setSelectedAclPerm(v as 'READ' | 'EDIT')}
                        >
                          <SelectTrigger aria-label="选择白名单成员权限" className="h-8 w-24 text-xs">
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
                    </div>
                  ) : (
                    <p className="border-t border-line pt-3 text-[11px] text-ink-subtle">
                      全部空间成员均已加入当前文档白名单，或空间暂无其他可授权成员。
                    </p>
                  )}

                  {whitelist.length > 0 ? (
                    <div className="space-y-1.5 border-t border-line pt-3">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
                        已授权协作者 ({whitelist.length})
                      </h3>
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
                              <span className="ml-1.5 text-[11px] text-ink-subtle">
                                {entry.email}
                              </span>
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
                              className="text-ink-subtle hover:text-rose-600 disabled:opacity-40 dark:hover:text-rose-400"
                              aria-label={`将 ${entry.username || entry.userId} 移出白名单`}
                              title="移出白名单"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-md border border-dashed border-line bg-surface py-4 text-center text-xs text-ink-subtle">
                      当前尚未配置单篇文档白名单，{isRestricted ? '仅所有者/边界创建者可访问' : '默认沿用空间成员角色权限'}。
                    </div>
                  )}
                </Card>
              </TabsContent>
            </div>
          </ScrollArea>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
};
