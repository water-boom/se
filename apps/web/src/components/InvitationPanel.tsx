import { useEffect, useState } from 'react';
import { Link2, Copy, UserPlus } from 'lucide-react';
import { UserRole, type WorkspaceInvitation, type WorkspaceMemberDto } from '@syncnote/shared';
import { apiClient } from '../services/apiClient';
import { kbStore } from '../services/knowledgeBaseStore';
import { buildAppPath } from '../services/workspaceNavigation';
import { useShareOrigin } from '../hooks/useShareOrigin';
import { copyTextToClipboard } from '../lib/clipboard';
import { formatApiErrorMessage } from '../lib/errorMessage';
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui';

export function InvitationPanel({
  workspaceId,
  onRefreshMembers,
}: {
  workspaceId: string;
  onRefreshMembers: (members: WorkspaceMemberDto[]) => void;
}) {
  const origin = useShareOrigin();
  const [role, setRole] = useState<WorkspaceInvitation['role']>(UserRole.VIEWER);
  const [items, setItems] = useState<WorkspaceInvitation[]>([]);
  const [created, setCreated] = useState<{ id: string; url: string }>();
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void apiClient
      .listInvitations(workspaceId)
      .then((list) => {
        if (active) setItems(list);
      })
      .catch(() => {
        if (active) setError('暂时无法读取邀请列表。');
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);
  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await action();
    } catch (e) {
      setError(formatApiErrorMessage(e, '操作失败，请重试。'));
    } finally {
      setBusy(false);
    }
  }
  async function create() {
    const { token, ...item } = await apiClient.createInvitation(workspaceId, role);
    const url = origin + buildAppPath() + '#invite=' + token;
    setCreated({ id: item.id, url });
    setItems((prev) => [item, ...prev]);
    setNotice(
      (await copyTextToClipboard(url))
        ? '已复制邀请链接，请仅发给受邀人。'
        : '请复制下方链接并发给受邀人。',
    );
  }
  async function refresh() {
    const [list, members] = await Promise.all([
      apiClient.listInvitations(workspaceId),
      apiClient.listMembers(workspaceId),
    ]);
    setItems(list);
    if (!list.some((x) => x.id === created?.id)) setCreated(undefined);
    kbStore.setMembers(workspaceId, members);
    onRefreshMembers(members);
    setNotice('已更新成员和邀请列表。');
  }
  return (
    <section className="space-y-2 rounded-lg border border-line bg-surface p-4 text-[13px]">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <UserPlus size={16} className="text-accent" />
          邀请加入空间
        </h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void perform(refresh)}
        >
          刷新成员
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-ink-muted [text-wrap:pretty]">
        持链接即可加入空间（受限页需单独授权），7 天内限 1 人使用。
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={role}
          disabled={busy}
          onValueChange={(value) => setRole(value as WorkspaceInvitation['role'])}
        >
          <SelectTrigger
            aria-label="邀请角色"
            className="h-9 w-[124px] shrink-0 text-[13px]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={UserRole.VIEWER}>只读成员</SelectItem>
            <SelectItem value={UserRole.EDITOR}>编辑成员</SelectItem>
          </SelectContent>
        </Select>
        <Button type="button" className="h-9" disabled={!origin || busy} onClick={() => void perform(create)}>
          <Link2 size={15} />
          生成并复制邀请链接
        </Button>
      </div>
      {!origin && <p className="text-xs text-ink-muted">请使用局域网地址访问或配置站点地址。</p>}
      {created && (
        <div className="flex gap-2">
          <Input
            aria-label="空间邀请链接"
            className="h-9"
            readOnly
            value={created.url}
            onFocus={(e) => e.target.select()}
          />
          <Button
            type="button"
            variant="outline"
            className="h-9 shrink-0"
            onClick={() =>
              void perform(async () =>
                setNotice(
                  (await copyTextToClipboard(created.url)) ? '已复制邀请链接。' : '请手动复制。',
                ),
              )
            }
          >
            <Copy size={14} />
            复制
          </Button>
        </div>
      )}
      {notice && (
        <p role="status" className="text-xs text-accent">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-status-danger">
          {error}
        </p>
      )}
      {items.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-ink-muted">
            待使用的邀请 · {items.length}
          </summary>
          <ul className="max-h-40 overflow-auto">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 border-b border-line py-1 text-xs"
              >
                <span>
                  {item.role === UserRole.EDITOR ? '编辑' : '只读'} · {item.id.slice(0, 6)} ·{' '}
                  {new Date(item.expiresAt).toLocaleString()} 到期
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      await apiClient.revokeInvitation(workspaceId, item.id);
                      setItems((prev) => prev.filter((x) => x.id !== item.id));
                      if (created?.id === item.id) setCreated(undefined);
                      setNotice('邀请已撤销。');
                    })
                  }
                >
                  撤销
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
