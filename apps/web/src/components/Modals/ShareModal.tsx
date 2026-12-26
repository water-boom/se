import { useShareOrigin } from '../../hooks/useShareOrigin';
import { InvitationPanel } from '../InvitationPanel';
import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Copy,
  Check,
  Trash2,
  Lock,
  UserPlus,
  ExternalLink,
  Link2,
  FileText,
  Globe,
} from 'lucide-react';
import { UserRole, AclItemDto, SharePermission, WorkspaceMemberDto, canManageDocumentAcls, isAtLeastEdit } from '@syncnote/shared';
import { kbStore, DocShareItem } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { teamRequirement, useTeamAvailability } from '../../hooks/useTeamAvailability';
import { shareableOrigin, siteOrigin } from '../../config/shareOrigin';
import { buildAppPath } from '../../services/workspaceNavigation';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import { copyTextToClipboard } from '../../lib/clipboard';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  Button,
  ConfirmDialog,
  Input,
  Badge,
  Checkbox,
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

export function buildShareUrl(token: string, origin?: string, basePath?: string): string {
  const resolvedOrigin = origin === undefined ? siteOrigin() : shareableOrigin(origin);
  if (!resolvedOrigin) return '';
  return `${resolvedOrigin}${buildAppPath(`share/${encodeURIComponent(token)}`, basePath)}`;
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
  basePath?: string,
): string {
  const url = buildShareUrl(share.shareToken, origin, basePath);
  if (!url) return '';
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
  restoreFocusOutside?: boolean;
  onClose: () => void;
}

/** Opening a different page (or reopening this one) never inherits a password, link or access list. */
export const ShareModal: React.FC<ShareModalProps> = (props) =>
  props.isOpen ? <ShareSession key={props.docId} {...props} /> : null;

type AccessEntry = Pick<AclItemDto, 'userId' | 'permission'>;
type Confirmation = { type: 'revoke'; link: DocShareItem } | { type: 'boundary'; restricted: boolean };

export interface AclDraftSelection {
  memberId: string;
  grant: 'READ' | 'EDIT';
}

/** 提交文档 ACL 变更；仅在明确要求清空草稿且持久化成功后才重置待选成员。 */
export async function saveDocumentAclDraft(params: {
  docId: string;
  nextRestricted: boolean;
  nextList: AccessEntry[];
  clearDraftOnSuccess?: boolean;
  currentDraft: AclDraftSelection;
  saveAcls: (
    docId: string,
    isRestricted: boolean,
    whitelist: Array<{ userId: string; permission: 'READ' | 'EDIT' }>,
  ) => Promise<{ isRestricted: boolean; whitelist: AclItemDto[] }>;
}): Promise<{
  restricted: boolean;
  whitelist: AclItemDto[];
  memberId: string;
  grant: 'READ' | 'EDIT';
}> {
  const updated = await params.saveAcls(
    params.docId,
    params.nextRestricted,
    params.nextList.map(({ userId, permission }) => ({ userId, permission })),
  );
  return {
    restricted: updated.isRestricted,
    whitelist: updated.whitelist,
    memberId: params.clearDraftOnSuccess ? '' : params.currentDraft.memberId,
    grant: params.clearDraftOnSuccess ? 'READ' : params.currentDraft.grant,
  };
}

export function shareIsExpired(expiresAt: string | null, now = Date.now()): boolean {
  if (!expiresAt) return false;
  const end = Date.parse(expiresAt);
  return !Number.isFinite(end) || end <= now;
}

function ShareSession({ onClose, docId, docTitle, isLocked: treeLocked = false, onRestrictionChanged, restoreFocusOutside }: ShareModalProps) {
  const node = kbStore.findDoc(docId);
  const availability = useTeamAvailability(node?.workspaceId || kbStore.getActiveWorkspace()?.id);
  const online = availability === 'ready' && Boolean(docId);
  const [serverLocked, setServerLocked] = useState(false);
  const isLocked = treeLocked || serverLocked;
  const [activeTab, setActiveTab] = useState<'shares' | 'acl'>('shares');
  const [permission, setPermission] = useState<SharePermission>(SharePermission.READ);
  const [allowExport, setAllowExport] = useState(true);
  const [disableCopy, setDisableCopy] = useState(false);
  const [includeChildren, setIncludeChildren] = useState(false);
  const [password, setPassword] = useState('');
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [copied, setCopied] = useState('');
  const [manualCopy, setManualCopy] = useState('');
  const shareOrigin = useShareOrigin();
  const workspace = kbStore.getActiveWorkspace();
  const [links, setLinks] = useState<DocShareItem[]>([]);
  const [restricted, setRestricted] = useState(Boolean(node?.isRestricted));
  const [whitelist, setWhitelist] = useState<AclItemDto[]>([]);
  const [canSetAcls, setCanSetAcls] = useState(false);
  const [members, setMembers] = useState<WorkspaceMemberDto[]>([]);
  const [memberId, setMemberId] = useState('');
  const [grant, setGrant] = useState<'READ' | 'EDIT'>('READ');
  const [loading, setLoading] = useState(online);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [notice, setNotice] = useState('');
  const firstLink = useRef<HTMLLIElement>(null);
  const copiedReset = useRef<number>();
  const ancestorRestricted = Boolean(node?.treePath.split('/').some(
    (id) => id && id !== docId && kbStore.findDoc(id)?.isRestricted,
  ));
  const accessible = online && !loading && !loadError && Boolean(docId);
  const mayCreate = Boolean(shareOrigin) && accessible && !ancestorRestricted && !restricted && !isLocked;
  const mayEditAcl = accessible && canSetAcls && !isLocked;
  const available = members.filter((m) => !whitelist.some((w) => w.userId === m.userId));

  useEffect(() => () => window.clearTimeout(copiedReset.current), []);

  useEffect(() => {
    if (!online || !docId) return;
    let current = true;
    setLoading(true);
    setLoadError('');
    // The tree does not carry effective per-document ACLs or a reliable creator ID.
    void Promise.all([
      apiClient.getShares(docId), kbStore.getDocumentAcls(docId), apiClient.getDocument(docId),
    ]).then(([shares, acl, detail]) => {
      if (!current) return;
      if (detail.id !== docId || !isAtLeastEdit(detail.effectivePermission)) {
        setLoadError('需要此页的编辑权限才能管理分享。');
        return;
      }
      setLinks(shares.filter((item) => item.docId === docId));
      setServerLocked(Boolean(detail.isLocked));
      setRestricted(acl.isRestricted);
      setWhitelist(acl.whitelist);
      setMembers(kbStore.getMembers(detail.workspaceId));
      setCanSetAcls(canManageDocumentAcls(
        detail.effectivePermission, detail.createdBy, apiClient.getCurrentUser()?.id, false,
      ));
    }).catch((err) => {
      if (current) setLoadError(formatApiErrorMessage(err, '分享与权限信息读取失败。'));
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [docId, online, attempt]);

  const mutate = async (action: () => Promise<void>) => {
    if (busy || !accessible) return;
    setBusy(true);
    setError('');
    setNotice('');
    setManualCopy('');
    setCopied('');
    try {
      await action();
    } catch (err) {
      setError(formatApiErrorMessage(err, '操作未完成，请重试'));
    } finally {
      setBusy(false);
    }
  };

  const savePermissions = async (
    nextRestricted: boolean,
    nextList: AccessEntry[],
    clearDraftOnSuccess = false,
  ) => {
    if (!mayEditAcl) return;
    await mutate(async () => {
      const nextState = await saveDocumentAclDraft({
        docId,
        nextRestricted,
        nextList,
        clearDraftOnSuccess,
        currentDraft: { memberId, grant },
        saveAcls: (id, flag, list) => kbStore.setDocumentAcls(id, flag, list),
      });
      setRestricted(nextState.restricted);
      setWhitelist(nextState.whitelist);
      if (nextState.restricted) setLinks([]);
      if (clearDraftOnSuccess) {
        setMemberId(nextState.memberId);
        setGrant(nextState.grant);
      }
      setNotice('团队访问权限已更新。');
      onRestrictionChanged?.();
    });
  };

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mayCreate) return;
    if (password && !password.trim()) {
      setError('请填写有效的访问密码，或清空后创建免密链接。');
      return;
    }
    void mutate(async () => {
      const item = await kbStore.createShare(
        docId, permission, allowExport, password.trim(), expiresInDays, disableCopy, includeChildren,
      );
      setLinks((previous) => [item, ...previous.filter((existing) => existing.id !== item.id)]);
      setPassword('');
      setNotice('分享链接已生成，尚未发送给任何人。');
      window.requestAnimationFrame(() => {
        firstLink.current?.scrollIntoView({ block: 'nearest' });
        firstLink.current?.querySelector('button')?.focus({ preventScroll: true });
      });
    });
  };

  const copy = async (link: DocShareItem, snippet = false) => {
    if (!accessible || shareIsExpired(link.expiresAt)) return;
    setManualCopy('');
    setError('');
    const text = snippet ? buildShareSnippet(docTitle, link, shareOrigin) : buildShareUrl(link.shareToken, shareOrigin);
    if (!await copyTextToClipboard(text)) {
      setManualCopy(text);
      setError('浏览器未允许复制，可在下方手动选择。');
      return;
    }
    setCopied((snippet ? 'snippet:' : 'link:') + link.id);
    window.clearTimeout(copiedReset.current);
    copiedReset.current = window.setTimeout(() => setCopied(''), 2000);
  };

  const confirmChange = async () => {
    if (!confirmation) return;
    if (confirmation.type === 'boundary') {
      await savePermissions(confirmation.restricted, whitelist);
    } else {
      await mutate(async () => {
        const id = confirmation.link.id;
        await kbStore.revokeShare(docId, id);
        setLinks((previous) => previous.filter((link) => link.id !== id));
        setNotice('链接已撤销。');
      });
    }
  };

  const tabClass = 'h-10 rounded-none border-b-2 border-transparent px-1 text-[13px] data-[state=active]:border-accent data-[state=active]:bg-transparent';
  const description = confirmation?.type === 'revoke'
    ? '撤销后，之前拿到这条链接的人将无法再通过它打开《' + docTitle + '》。其他链接不受影响。'
    : confirmation?.restricted
      ? '开启后，未获授权的成员可能无法再访问。此页和下级页面的已有外链将被撤销，解除限制后也不会恢复。'
      : '关闭后将恢复继承上级页面或工作空间的权限，更多团队成员可能可以访问此页及其子页。单独指定的成员权限仍会保留。';

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent
          className="flex max-sm:h-dvh max-sm:w-full max-sm:rounded-none sm:max-h-[min(90dvh,780px)] max-w-xl flex-col overflow-hidden sm:rounded-xl bg-surface p-0"
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            if (event.repeat || event.isComposing || event.keyCode === 229) return;
            event.stopPropagation();
            onClose();
          }}
          onCloseAutoFocus={restoreFocusOutside ? (event) => event.preventDefault() : undefined}
        >
          <header className="flex shrink-0 items-start justify-between gap-3 px-4 pt-5 sm:px-6">
            <div className="min-w-0 border-l-2 border-accent pl-3">
              <DialogTitle className="text-base font-semibold">分享与访问权限</DialogTitle>
              <p className="mt-1 truncate text-[13px] text-ink-muted" title={docTitle}>{docTitle}</p>
            </div>
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={onClose} aria-label="关闭分享设置">
              <X size={17} aria-hidden="true" />
            </Button>
          </header>

          {!online ? (
            <p role="status" className="px-6 pb-6 pt-3 text-sm leading-6 text-ink-muted">
              {availability === 'ready' ? '请先打开一个有权访问的文档。' : teamRequirement(availability, '管理分享与权限')}
            </p>
          ) : <Tabs value={activeTab} onValueChange={(tab) => {
            setActiveTab(tab as 'shares' | 'acl');
            setNotice('');
            setError('');
            setManualCopy('');
          }} className="mt-2 flex min-h-0 flex-1 flex-col">
            <TabsList aria-label="分享与权限视图切换" className="w-full shrink-0 justify-start gap-5 rounded-none border-0 border-b border-line bg-surface px-4 py-0 sm:px-6">
              <TabsTrigger value="shares" className={tabClass}><Globe size={15} aria-hidden="true" />外部链接</TabsTrigger>
              <TabsTrigger value="acl" className={tabClass}><Lock size={14} aria-hidden="true" />团队权限</TabsTrigger>
            </TabsList>
            {error && <p role="alert" className="mx-4 mt-3 text-[13px] text-status-danger sm:mx-6">{error}</p>}
            {notice && <p role="status" className="mx-4 mt-3 text-[13px] text-ink-muted sm:mx-6">{notice}</p>}
            {manualCopy && (
              <textarea aria-label="手动复制分享链接或文案" value={manualCopy} readOnly
                className="mx-4 mt-2 resize-y rounded-md border border-control bg-canvas p-2 text-xs sm:mx-6"
                onFocus={(e) => e.currentTarget.select()} />
            )}
            <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 text-[13px] sm:px-6 sm:py-5">
              {loading ? <p role="status" className="text-ink-muted">正在读取访问权限…</p> : loadError ? (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-status-danger">
                  {loadError}<Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>重新加载</Button>
                </div>
              ) : (
                <>
                  {isLocked && (
                    <p className="mb-3 flex items-start gap-2 text-xs leading-relaxed text-ink-muted" role="status">
                      <Lock size={15} className="shrink-0" aria-hidden="true" />
                      已定稿。不能创建外链或调整团队权限，已有链接仍可管理。
                    </p>
                  )}

                  <TabsContent value="shares">
                    {restricted || ancestorRestricted ? (
                      <div className="space-y-2 py-3">
                        <p className="font-semibold">{restricted ? '此页已限制访问' : '上级页面已限制访问'}</p>
                        <p className="text-ink-muted">受限范围内的页面不能创建公开外链。</p>
                        <Button variant="outline" onClick={() => setActiveTab('acl')}>查看团队权限</Button>
                      </div>
                    ) : !isLocked && (
                      <form onSubmit={create} className="space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="min-w-0">
                            <label htmlFor="share-permission" className="mb-1.5 block font-medium">访客可以</label>
                            <Select value={permission} disabled={!mayCreate || busy} onValueChange={(value) => setPermission(value as SharePermission)}>
                              <SelectTrigger id="share-permission" className="h-9"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value={SharePermission.READ}>仅阅读</SelectItem>
                                <SelectItem value={SharePermission.COMMENT}>阅读与评论</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="min-w-0">
                            <label htmlFor="share-expires" className="mb-1.5 block font-medium">有效期</label>
                            <Select value={String(expiresInDays)} disabled={!mayCreate || busy} onValueChange={(v) => setExpiresInDays(Number(v))}>
                              <SelectTrigger id="share-expires" className="h-9"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="1">1 天</SelectItem>
                                <SelectItem value="7">7 天</SelectItem>
                                <SelectItem value="30">30 天</SelectItem>
                                <SelectItem value="0">永久有效</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div>
                          <label htmlFor="share-password" className="mb-1.5 block font-medium">访问密码（可选）</label>
                          <Input id="share-password" name="share-password" type="password" autoComplete="new-password" maxLength={128}
                            autoCorrect="off" spellCheck={false} disabled={!mayCreate || busy} value={password} className="h-9"
                            onChange={(e) => setPassword(e.target.value)} placeholder="留空后，拿到链接的人无需密码即可打开" />
                        </div>
                        <fieldset disabled={!mayCreate || busy} className="space-y-3">
                          <legend className="sr-only">链接范围和下载权限</legend>
                          <label htmlFor="share-include-children" className="flex cursor-pointer items-start gap-2.5">
                            <Checkbox id="share-include-children" className="mt-0.5" disabled={!mayCreate || busy} checked={includeChildren}
                              onCheckedChange={(v) => setIncludeChildren(v === true)} />
                            <span className="space-y-1">
                              <span className="block font-medium">发布为目录帮助中心（包含非受限子章节）</span>
                              <span className="block text-xs leading-relaxed text-ink-muted">
                                开启后访客可通过左侧目录浏览该章节下的公开子页，受限或已删除的页面不会显示。
                              </span>
                            </span>
                          </label>
                          <div className="flex flex-wrap gap-x-6 gap-y-2.5 pt-1">
                            <label htmlFor="share-allow-export" className="flex cursor-pointer items-center gap-2.5">
                              <Checkbox id="share-allow-export" disabled={!mayCreate || busy} checked={allowExport} onCheckedChange={(v) => setAllowExport(v === true)} />
                              允许下载附件与导出
                            </label>
                            <label htmlFor="share-disable-copy" className="flex cursor-pointer items-center gap-2.5">
                              <Checkbox id="share-disable-copy" disabled={!mayCreate || busy || !allowExport} checked={!allowExport || disableCopy}
                                onCheckedChange={(v) => setDisableCopy(v === true)} />
                              限制复制和右键菜单
                            </label>
                          </div>
                        </fieldset>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <p className="text-xs text-ink-muted">
                            {includeChildren ? '本页与公开子页' : '仅本页'} · {password.trim() ? '需密码' : '免密'} · {allowExport ? '可导出' : '不可导出'}
                          </p>
                          <Button type="submit" className="h-9 w-full sm:w-auto" disabled={!mayCreate || busy}>
                            <Link2 size={15} aria-hidden="true" />生成分享链接
                          </Button>
                        </div>
                      </form>
                    )}

                    {!shareOrigin && <p role="status" className="mt-3 text-xs text-ink-muted">
                      暂无可分享的地址。请从局域网 IP 或域名打开本站，或配置 VITE_PUBLIC_ORIGIN。
                    </p>}
                    <section aria-label="已创建的分享链接" className="mt-5 border-t border-line pt-4">
                      <h3 className="text-sm font-semibold">已创建的链接 <span className="text-xs font-normal text-ink-muted">{links.length} 条</span></h3>
                      {!links.length && <p className="mt-2 text-xs text-ink-muted">此页暂无分享链接。</p>}
                      <ul className="divide-y divide-line">
                        {links.map((link, index) => {
                          const expired = shareIsExpired(link.expiresAt);
                          const url = buildShareUrl(link.shareToken, shareOrigin);
                          const usable = Boolean(url) && accessible && !restricted && !ancestorRestricted && !expired;
                          return (
                            <li key={link.id} ref={index === 0 ? firstLink : undefined} className="space-y-2 py-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant={link.permission === SharePermission.COMMENT ? 'accent' : 'neutral'}>
                                  {link.permission === SharePermission.COMMENT ? '可评论' : '仅阅读'}
                                </Badge>
                                {link.includeChildren && <Badge>目录站点 · 帮助中心</Badge>}
                                {link.hasPassword && <Badge><Lock size={11} aria-hidden="true" />需密码</Badge>}
                                {!link.allowExport && <Badge>禁止导出</Badge>}
                                {(link.disableCopy || !link.allowExport) && <Badge>限制复制</Badge>}
                                <span className={expired ? 'text-xs text-status-danger' : 'text-xs text-ink-muted'}>
                                  {expired ? '已过期' : link.expiresAt ? new Date(link.expiresAt).toLocaleString('zh-CN') + ' 到期' : '永久有效'}
                                </span>
                              </div>
                              {usable && <p className="truncate font-mono text-xs text-ink-muted" title={url}>{url}</p>}
                              <div className="flex flex-wrap items-center gap-1.5">
                                {usable && (
                                  <>
                                    <Button variant="outline" size="sm" className="h-9" disabled={busy} onClick={() => void copy(link)}>
                                      {copied === 'link:' + link.id ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                                      {copied === 'link:' + link.id ? '已复制链接' : '复制链接'}
                                    </Button>
                                    <Button variant="ghost" size="sm" className="h-9" disabled={busy} onClick={() => void copy(link, true)}>
                                      <FileText size={14} aria-hidden="true" />{copied === 'snippet:' + link.id ? '已复制文案' : '复制分享文案'}
                                    </Button>
                                    <a href={url} target="_blank" rel="noopener noreferrer"
                                      className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-xs font-medium text-accent hover:bg-accent-soft">
                                      <ExternalLink size={13} aria-hidden="true" />新窗口预览
                                    </a>
                                  </>
                                )}
                                {accessible && <Button variant="ghost" size="sm" className="ml-auto h-9 text-status-danger" disabled={busy}
                                  aria-label={'撤销分享链接 ' + (index + 1)} onClick={() => setConfirmation({ type: 'revoke', link })}>
                                  <Trash2 size={13} aria-hidden="true" />撤销
                                </Button>}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  </TabsContent>

                  <TabsContent value="acl" className="space-y-5">
                    {workspace && workspace.id === node?.workspaceId &&
                      (workspace.role === UserRole.ADMIN || workspace.role === UserRole.OWNER) && (
                        <InvitationPanel key={workspace.id} workspaceId={workspace.id} onRefreshMembers={setMembers} />
                      )}
                    <div className="flex items-start gap-4">
                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="font-semibold">限制此页及其子页的访问</h3>
                        <p className="text-xs leading-relaxed text-ink-muted">
                          {restricted
                            ? '已限制访问。仅空间所有者、此页创建者和指定的成员可进入此范围。'
                            : ancestorRestricted
                              ? '当前继承受限上级的访问范围。授权此页不能绕过上级限制。'
                              : '当前继承空间权限。可以为个别成员单独指定此页的权限。'}
                        </p>
                        {!restricted && mayEditAcl && (
                          <p className="text-xs text-status-wip">开启限制会撤销此页和下级页面的已有外链。</p>
                        )}
                      </div>
                      {mayEditAcl ? (
                        <Switch checked={restricted} disabled={busy} aria-label="切换文档受限权限门控"
                          onCheckedChange={(value) => setConfirmation({ type: 'boundary', restricted: value })} />
                      ) : <Badge>{restricted ? '受限' : '继承'}</Badge>}
                    </div>
                    {!mayEditAcl && !isLocked && online && (
                      <p className="text-xs text-ink-muted">仅有相应权限的管理员、所有者或此页创建者可调整团队权限。</p>
                    )}
                    {mayEditAcl && available.length > 0 && (
                      <div className="space-y-2 border-t border-line pt-4">
                        <h3 className="font-medium">指定团队成员</h3>
                        <div className="flex flex-wrap items-center gap-2">
                          <Select value={memberId} onValueChange={setMemberId} disabled={busy}>
                            <SelectTrigger className="h-9 min-w-0 flex-[1_1_200px] [&>span]:truncate" aria-label="选择空间成员加入访问白名单">
                              <SelectValue placeholder="选择空间成员" />
                            </SelectTrigger>
                            <SelectContent className="max-w-[calc(100vw-2rem)]">
                              {available.map((member) => (
                                <SelectItem key={member.userId} value={member.userId} className="[overflow-wrap:anywhere]">
                                  {member.username} ({member.email})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Select value={grant} onValueChange={(value) => setGrant(value as 'READ' | 'EDIT')} disabled={busy}>
                            <SelectTrigger aria-label="选择白名单成员权限" className="h-9 w-28"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="READ">仅阅读</SelectItem><SelectItem value="EDIT">可编辑</SelectItem>
                            </SelectContent>
                          </Select>
                          <Button variant="outline" className="h-9" disabled={!memberId || busy}
                            onClick={() => {
                              if (!memberId) return;
                              void savePermissions(
                                restricted,
                                [...whitelist, { userId: memberId, permission: grant }],
                                true,
                              );
                            }}>
                            <UserPlus size={15} aria-hidden="true" />授权
                          </Button>
                        </div>
                      </div>
                    )}
                    <section className="border-t border-line pt-4">
                      <h3 className="mb-2 font-semibold">单独指定的权限 · {whitelist.length}</h3>
                      {!whitelist.length && <p className="text-xs text-ink-muted">尚未单独指定成员。</p>}
                      <ul className="divide-y divide-line">
                        {whitelist.map((entry) => (
                          <li key={entry.userId} className="flex items-center gap-2 py-2">
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium">{entry.username || entry.email || '未命名成员'}</p>
                              {entry.email && <p className="truncate text-xs text-ink-muted">{entry.email}</p>}
                            </div>
                            <Badge>{entry.permission === 'EDIT' ? '可编辑' : '仅阅读'}</Badge>
                            {mayEditAcl && <Button variant="ghost" className="shrink-0 text-status-danger" size="sm" disabled={busy}
                              aria-label={'移除 ' + (entry.username || entry.email) + ' 的单独授权'}
                              onClick={() => void savePermissions(restricted, whitelist.filter((item) => item.userId !== entry.userId))}>
                              移除
                            </Button>}
                          </li>
                        ))}
                      </ul>
                    </section>
                  </TabsContent>
                </>
              )}
            </div>
          </Tabs>}
        </DialogContent>
      </Dialog>
      {online && confirmation && (
        <ConfirmDialog open onOpenChange={(open) => { if (!open) setConfirmation(null); }}
          title={confirmation.type === 'revoke' ? '撤销这条分享链接？' : confirmation.restricted ? '限制此页及其子页的访问？' : '关闭此页访问限制？'}
          description={description} confirmText={confirmation.type === 'revoke' ? '撤销链接' : confirmation.restricted ? '开启限制' : '关闭限制'}
          onConfirm={confirmChange} />
      )}
    </>
  );
}
