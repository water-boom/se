import { InvitationPanel } from '../../InvitationPanel';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, Check, Crown, MoreHorizontal, Search, Trash2, UserPlus, Users } from 'lucide-react';
import { UserRole, type WorkspaceMemberDto } from '@syncnote/shared';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { apiClient } from '../../../services/apiClient';
import { formatApiErrorMessage } from '../../../lib/errorMessage';
import { Button, ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui';

export interface MemberMatrixProps {
  workspaceId?: string;
  onMembershipChanged?: () => void;
}

const ROLES = {
  OWNER: { label: '所有者 (Owner)', brief: '所有者', detail: '管理空间和配额，可删除空间和转移所有权。' },
  ADMIN: { label: '管理员 (Admin)', brief: '管理员', detail: '管理成员，查阅空间审计和存储用量。' },
  EDITOR: { label: '可编辑 (Editor)', brief: '可编辑', detail: '创建和编辑获准的文档、管理标签、上传附件。' },
  VIEWER: { label: '仅只读 (Viewer)', brief: '只读', detail: '阅读可访问的文档、发表评论和下载可见附件。' },
} as const;
const ASSIGNABLE_ROLES = [UserRole.ADMIN, UserRole.EDITOR, UserRole.VIEWER];

export const MEMBER_REMOVAL_NOTICE =
  '成员将失去本空间的访问权，活跃协同连接将断开；该成员在此空间创建的分享链接也将失效。';

function RoleOptions() {
  return (
    <>
      {ASSIGNABLE_ROLES.map((role) => (
        <SelectItem key={role} value={role}>
          {ROLES[role].brief}
        </SelectItem>
      ))}
    </>
  );
}

export function MemberMatrix({ workspaceId, onMembershipChanged }: MemberMatrixProps) {
  const activeWs = kbStore.getActiveWorkspace();
  const currentWsId = workspaceId || activeWs?.id || '';
  const currentUser = apiClient.getCurrentUser();
  const [email, setEmail] = useState('');
  const [initialRole, setInitialRole] = useState<UserRole>(UserRole.EDITOR);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'ALL' | UserRole>('ALL');
  const [members, setMembers] = useState(() => [...kbStore.getMembers(currentWsId)]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [pending, setPending] = useState(false);
  const hasPending = useRef(false);
  const loadSequence = useRef(0);
  const [action, setAction] = useState<{ kind: 'transfer' | 'remove'; member: WorkspaceMemberDto } | null>(null);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const userRole = members.find((m) => m.userId === currentUser?.id)?.role ||
    (activeWs?.id === currentWsId ? activeWs?.role : undefined) || UserRole.VIEWER;
  const canManage = userRole === UserRole.OWNER || userRole === UserRole.ADMIN;
  const needle = query.trim().toLocaleLowerCase();
  const matches = members.filter(
    (member) => (filter === 'ALL' || member.role === filter) &&
      (!needle || member.username.toLocaleLowerCase().includes(needle) || member.email.toLocaleLowerCase().includes(needle)),
  );

  const loadMembers = useCallback(async () => {
    if (!currentWsId) return;
    const request = ++loadSequence.current;
    setLoadError('');
    if (kbStore.getIsDemoMode() || !apiClient.getToken()) {
      setMembers([...kbStore.getMembers(currentWsId)]);
      return;
    }
    setLoading(true);
    try {
      const list = await apiClient.listMembers(currentWsId);
      if (request !== loadSequence.current) return;
      kbStore.setMembers(currentWsId, list);
      setMembers(list);
    } catch (failure) {
      if (request !== loadSequence.current) return;
      setLoadError(formatApiErrorMessage(failure, '暂时无法加载成员列表。'));
    } finally {
      if (request === loadSequence.current) setLoading(false);
    }
  }, [currentWsId]);
  useEffect(() => {
    void loadMembers();
    return () => { loadSequence.current += 1; };
  }, [loadMembers]);

  const mutate = async (update: () => Promise<string>) => {
    if (!canManage || hasPending.current || !currentWsId) return;
    hasPending.current = true;
    loadSequence.current += 1;
    setLoading(false);
    setPending(true);
    setError('');
    setSuccess('');
    try {
      setSuccess(await update());
      setMembers([...kbStore.getMembers(currentWsId)]);
    } catch (failure) {
      setMembers([...kbStore.getMembers(currentWsId)]);
      setError(formatApiErrorMessage(failure, '成员变更未完成，请重试。'));
    } finally {
      hasPending.current = false;
      setPending(false);
    }
  };

  const addMember = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!email.trim()) return;
    void mutate(async () => {
      const added = await kbStore.inviteMember(email.trim(), initialRole, currentWsId);
      setEmail('');
      return '已添加 ' + (added.username || added.email) + '。';
    });
  };

  const setRole = (member: WorkspaceMemberDto, role: UserRole) => {
    if (member.role === role) return;
    void mutate(async () => {
      await kbStore.updateMemberRole(member.id, role, currentWsId);
      if (member.userId === currentUser?.id) onMembershipChanged?.();
      return (member.username || member.email) + ' 的角色已更新。';
    });
  };

  const finishAction = async () => {
    if (!action) return;
    const { kind, member } = action;
    await mutate(async () => {
      if (kind === 'transfer') {
        await apiClient.transferWorkspaceOwner(currentWsId, { targetUserId: member.userId });
        // Update visible capabilities as soon as ownership changes.
        await loadMembers();
        onMembershipChanged?.();
        return '已将所有权交给 ' + member.username + '。';
      }
      await kbStore.removeMember(member.id, currentWsId);
      if (member.userId === currentUser?.id) onMembershipChanged?.();
      return '已移出 ' + (member.username || member.email) + '。';
    });
  };

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h3 className="text-lg font-semibold tracking-tight text-ink">成员与权限</h3>
        <p className="text-[13px] leading-relaxed text-ink-muted">
          {canManage ? '添加成员，或调整他们在这个空间中的角色。' : '你是' + ROLES[userRole].brief + '成员，可以查看成员列表；角色由空间管理者调整。'}
        </p>
      </header>

      {canManage && currentWsId && !kbStore.getIsDemoMode() && (
        <InvitationPanel key={currentWsId} workspaceId={currentWsId} onRefreshMembers={setMembers} />
      )}
      {canManage && (
        <form onSubmit={addMember} className="space-y-2 rounded-lg border border-line bg-surface p-3.5 sm:p-4">
          <h4 className="flex items-center gap-2 text-sm font-semibold"><UserPlus size={15} className="text-accent" aria-hidden="true" /> 添加成员</h4>
          <p id="member-add-hint" className="text-xs leading-relaxed text-ink-muted">输入已注册的 Noter 账户邮箱。添加立即生效，不会发送邮件。</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="member-invite-email" className="sr-only">成员账户邮箱</label>
            <Input
              id="member-invite-email"
              type="email"
              required
              aria-describedby="member-add-hint"
              autoCorrect="off"
              spellCheck={false}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="已注册的邮箱"
              className="min-w-0 flex-1"
            />
            <div className="flex min-w-0 gap-2">
              <label htmlFor="member-invite-role" className="sr-only">新成员角色</label>
              <Select
                value={initialRole}
                onValueChange={(value) => setInitialRole(value as UserRole)}
              >
                <SelectTrigger
                  id="member-invite-role"
                  aria-label="新成员角色"
                  className="h-8 min-w-[104px] flex-1 text-[13px] sm:flex-initial"
                >
                  <SelectValue>{ROLES[initialRole].brief}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <RoleOptions />
                </SelectContent>
              </Select>
              <Button type="submit" disabled={pending || !email.trim()}>添加成员</Button>
            </div>
          </div>
        </form>
      )}

      {(success || error || loadError) && (
        <div className="space-y-2">
          {success && <p role="status" className="flex items-center gap-1.5 text-[13px] text-status-ready"><Check size={15} aria-hidden="true" />{success}</p>}
          {error && <p role="alert" className="flex items-center gap-1.5 text-[13px] text-rose-700 dark:text-rose-300"><AlertCircle size={15} aria-hidden="true" />{error}</p>}
          {loadError && <div role="alert" className="flex items-center justify-between gap-2 text-[13px] text-rose-700 dark:text-rose-300"><span>{loadError}</span><Button variant="outline" size="sm" onClick={() => void loadMembers()}>重试</Button></div>}
        </div>
      )}

      <section aria-label="空间成员列表" className="min-w-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-2 text-sm font-semibold"><Users size={15} className="text-ink-muted" aria-hidden="true" />空间成员 <span className="text-xs font-normal text-ink-muted">{members.length} 位</span></h4>
          {loading && <span className="text-xs text-ink-muted" role="status">正在同步成员…</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[150px] flex-1">
            <label htmlFor="member-filter-search" className="sr-only">搜索成员姓名或邮箱</label>
            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
            <Input id="member-filter-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)}
              placeholder="姓名或邮箱" className="w-full pl-8" />
          </div>
          <Select
            value={filter}
            onValueChange={(value) => setFilter(value as 'ALL' | UserRole)}
          >
            <SelectTrigger
              aria-label="按成员角色筛选"
              className="h-8 w-auto min-w-[124px] text-[13px]"
            >
              <SelectValue>
                {filter === 'ALL' ? `全部 (${members.length})` : ROLES[filter].brief}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">全部 ({members.length})</SelectItem>
              {Object.entries(ROLES).map(([role, info]) => (
                <SelectItem key={role} value={role}>
                  {info.brief} ({members.filter((member) => member.role === role).length})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {matches.length > 0 ? (
          <ul className="divide-y divide-line border-y border-line">
            {matches.map((member) => {
              const name = member.username || member.email;
              const isMe = currentUser?.id === member.userId;
              const isOwner = member.role === UserRole.OWNER;
              const canChange = canManage && !isOwner && (userRole === UserRole.OWNER || member.role !== UserRole.ADMIN || isMe);
              return (
                <li key={member.id} className="flex min-w-0 items-center gap-2 py-2.5 sm:gap-3">
                  <img src={member.avatarUrl || '/avatars/blue.svg'} alt="" className="h-8 w-8 shrink-0 rounded-full border border-line object-cover"
                    onError={(event) => { if (!event.currentTarget.src.endsWith('/avatars/blue.svg')) event.currentTarget.src = '/avatars/blue.svg'; }} />
                  <div className="min-w-0 flex-1">
                    <p className="flex min-w-0 items-center gap-1.5 text-[13px] font-medium">
                      <span className="truncate" title={name}>{name}</span>
                      {isMe && <span className="shrink-0 text-xs font-normal text-ink-muted">你</span>}
                    </p>
                    <p className="truncate text-xs text-ink-muted" title={member.email}>{member.email}</p>
                  </div>
                  {canChange ? (
                    <Select
                      value={member.role}
                      disabled={pending}
                      onValueChange={(value) => setRole(member, value as UserRole)}
                    >
                      <SelectTrigger
                        aria-label={'设置 ' + name + ' 的空间角色'}
                        className="h-8 w-auto min-w-[84px] text-xs"
                      >
                        <SelectValue>{ROLES[member.role].brief}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <RoleOptions />
                      </SelectContent>
                    </Select>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-subtle px-2 py-1 text-xs text-ink-muted">
                      {isOwner && <Crown size={12} aria-hidden="true" />}{ROLES[member.role].brief}
                    </span>
                  )}
                  {canChange && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label={'管理成员 ' + name} disabled={pending}><MoreHorizontal size={16} aria-hidden="true" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {userRole === UserRole.OWNER && <DropdownMenuItem onSelect={() => setAction({ kind: 'transfer', member })}><Crown size={14} />转移所有权</DropdownMenuItem>}
                        <DropdownMenuItem onSelect={() => setAction({ kind: 'remove', member })} className="text-rose-700 dark:text-rose-300"><Trash2 size={14} />移出成员</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </li>
              );
            })}
          </ul>
        ) : !loading && !loadError && (
          <div className="border-y border-line py-6 text-center text-[13px] text-ink-muted">
            {needle || filter !== 'ALL' ? (
              <>未找到匹配成员。 <Button size="sm" variant="ghost" onClick={() => { setQuery(''); setFilter('ALL'); }}>清除筛选</Button></>
            ) : '没有可显示的成员。'}
          </div>
        )}
      </section>

      <details className="border-b border-line pb-3 text-[13px]">
        <summary className="cursor-pointer py-1 font-medium text-ink-muted">各角色能做什么</summary>
        <dl className="mt-2 divide-y divide-line">
          {Object.entries(ROLES).map(([role, info]) => (
            <div key={role} className="grid grid-cols-[minmax(7.5rem,1fr)_2fr] gap-2 py-2">
              <dt className="font-medium">{info.label}</dt><dd className="leading-relaxed text-ink-muted">{info.detail}</dd>
            </div>
          ))}
        </dl>
      </details>

      <ConfirmDialog
        open={Boolean(action)}
        onOpenChange={(open) => { if (!open) setAction(null); }}
        title={action?.kind === 'transfer' ? '转移空间所有权' : '移出空间成员'}
        description={action?.kind === 'transfer'
          ? '将由 ' + action.member.username + ' 成为空间所有者，你会转为管理员。'
          : '将移出 ' + (action?.member.username || action?.member.email || '此成员') + '。' + MEMBER_REMOVAL_NOTICE}
        confirmText={action?.kind === 'transfer' ? '确认转移' : '确认移出'}
        destructive={action?.kind !== 'transfer'}
        onConfirm={finishAction}
      />
    </div>
  );
}
