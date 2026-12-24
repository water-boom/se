import React, { useState, useEffect, useRef } from 'react';
import {
  Building2,
  Smile,
  Copy,
  Check,
  Loader2,
  Trash2,
  Sparkles,
  AlertCircle,
  Hash,
  ShieldAlert,
} from 'lucide-react';
import { UserRole, WorkspaceSummary } from '@syncnote/shared';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { apiClient } from '../../../services/apiClient';
import { teamRequirement, useTeamAvailability } from '../../../hooks/useTeamAvailability';
import { GEOMETRIC_EMBLEMS, DocEmblemIcon } from '../../Editor/emblems';
import { copyTextToClipboard } from '../../../lib/clipboard';
import {
  Button,
  Input,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '../../ui';
import { cn } from '../../../lib/utils';

export interface WorkspaceGeneralProps {
  workspace?: WorkspaceSummary | null;
  focusQuota?: boolean;
  onWorkspaceUpdated?: (ws: WorkspaceSummary) => void;
  onWorkspaceDeleted?: (wsId: string) => void;
}

const DEFAULT_QUOTA_BYTES = 1024 * 1024 * 1024;
const QUOTA_PRESETS = [
  { label: '512 MB', bytes: 512 * 1024 * 1024 },
  { label: '1 GB（默认）', bytes: 1024 * 1024 * 1024 },
  { label: '2 GB', bytes: 2 * 1024 * 1024 * 1024 },
  { label: '5 GB', bytes: 5 * 1024 * 1024 * 1024 },
  { label: '10 GB', bytes: 10 * 1024 * 1024 * 1024 },
];

export const WorkspaceGeneral: React.FC<WorkspaceGeneralProps> = ({
  workspace: propWorkspace,
  focusQuota,
  onWorkspaceUpdated,
  onWorkspaceDeleted,
}) => {
  const currentWs = propWorkspace || kbStore.getActiveWorkspace();
  const quotaAvailability = useTeamAvailability(currentWs?.id);
  const quotaKnown = quotaAvailability === 'ready' && typeof currentWs?.storageQuotaBytes === 'number' && currentWs.storageQuotaBytes > 0;
  const quotaRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!focusQuota || !quotaKnown) return;
    const frame = window.requestAnimationFrame(() => {
      quotaRef.current?.scrollIntoView({ block: 'center' });
      quotaRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusQuota, quotaKnown, currentWs?.id]);
  const [name, setName] = useState(currentWs?.name || '');
  const [icon, setIcon] = useState(currentWs?.icon || 'emblem:folio');
  const [quotaBytes, setQuotaBytes] = useState<number>(
    Number(currentWs?.storageQuotaBytes || DEFAULT_QUOTA_BYTES),
  );
  const [copiedSlug, setCopiedSlug] = useState(false);

  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Danger zone state
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmSlugInput, setConfirmSlugInput] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [dangerError, setDangerError] = useState('');

  useEffect(() => {
    if (currentWs) {
      setName(currentWs.name);
      setIcon(currentWs.icon || 'emblem:folio');
      setQuotaBytes(Number(currentWs.storageQuotaBytes || DEFAULT_QUOTA_BYTES));
      setConfirmSlugInput('');
    }
  }, [currentWs?.id, currentWs?.name, currentWs?.icon, currentWs?.storageQuotaBytes]);

  useEffect(() => {
    setConfirmDelete(false);
    setDangerError('');
  }, [currentWs?.id]);

  if (!currentWs) {
    return (
      <div className="p-8 text-center text-sm text-ink-muted">未找到有效的工作空间上下文。</div>
    );
  }

  const currentUser = apiClient.getCurrentUser();
  const isOwner =
    currentWs.role === UserRole.OWNER || (currentUser && currentWs.ownerId === currentUser.id);

  const currentQuotaBytes = Number(currentWs.storageQuotaBytes || DEFAULT_QUOTA_BYTES);
  const hasChanges =
    name.trim() !== currentWs.name ||
    (icon.trim() || 'emblem:folio') !== (currentWs.icon || 'emblem:folio') ||
    (quotaKnown && quotaBytes !== currentQuotaBytes);

  const handleCopySlug = async () => {
    if (!currentWs.slug) return;
    const copied = await copyTextToClipboard(currentWs.slug);
    if (copied) {
      setCopiedSlug(true);
      setTimeout(() => setCopiedSlug(false), 2000);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!isOwner) {
      setErrorMsg('仅空间所有者（OWNER）可修改空间通用属性、配额或删除空间');
      return;
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('工作空间名称不能为空');
      return;
    }

    setSaving(true);
    try {
      const updated = await kbStore.updateWorkspace(currentWs.id, {
        name: trimmedName,
        icon: icon.trim() || 'emblem:folio',
        ...(quotaKnown ? { storageQuotaBytes: quotaBytes } : {}),
      });
      if (updated) {
        setName(updated.name);
        setIcon(updated.icon || 'emblem:folio');
        setSuccessMsg('工作空间属性已成功更新并生效');
        onWorkspaceUpdated?.(updated);
        setTimeout(() => setSuccessMsg(''), 4000);
      }
    } catch (err: any) {
      setErrorMsg(err.message || '更新空间属性失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWorkspace = async () => {
    if (!isOwner) {
      setDangerError('仅工作空间所有者可删除空间');
      return;
    }

    if (confirmSlugInput.trim() !== currentWs.slug) {
      setDangerError('空间标识不匹配');
      return;
    }

    setIsDeleting(true);
    setDangerError('');
    try {
      await kbStore.deleteWorkspace(currentWs.id);
      onWorkspaceDeleted?.(currentWs.id);
    } catch (err: any) {
      setDangerError(err.message || '删除空间失败，请稍后重试');
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold tracking-tight text-ink">空间设置</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
          管理当前空间的名称、图标和存储上限。
        </p>
      </div>

      {successMsg && (
        <div role="status" className="flex items-center gap-2 border-l-2 border-status-ready px-3 py-1 text-[13px] text-status-ready">
          <Check size={14} className="shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="flex items-center gap-2 border-l-2 border-rose-500/50 px-3 py-1 text-[13px] text-rose-700 dark:text-rose-300">
          <AlertCircle size={14} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!isOwner && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-line bg-subtle/60 px-3.5 py-2.5 text-xs text-ink-muted"
        >
          <ShieldAlert size={14} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          <span>
            您当前角色非空间所有者（OWNER），空间名称、徽章标识、存储配额与删除操作已锁定为只读。
          </span>
        </div>
      )}

      {/* General Settings Form */}
      <form onSubmit={handleSave} className="space-y-5">
        <div>
          <label className="mb-2 block text-xs font-medium text-ink">空间徽章标识</label>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 select-none items-center justify-center rounded-lg border border-line bg-surface text-ink">
              <DocEmblemIcon icon={icon} size={22} />
            </div>

            <div className="min-w-0 flex-1">
              <div className="mb-2 text-[11px] text-ink-muted">选择几何徽章或自定义符号：</div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="空间图标">
                {GEOMETRIC_EMBLEMS.map((em) => {
                  const active = icon === em.value;
                  return (
                    <button
                      key={em.id}
                      type="button"
                      disabled={!isOwner}
                      aria-pressed={active}
                      onClick={() => {
                        setIcon(em.value);
                        setErrorMsg('');
                      }}
                      className={cn(
                        'flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                        active
                          ? 'border-accent-border bg-accent-soft font-medium text-accent'
                          : 'border-line bg-surface text-ink-muted hover:bg-hover hover:text-ink',
                      )}
                    >
                      <DocEmblemIcon icon={em.value} size={13} />
                      <span>{em.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <div className="relative max-w-xs flex-1">
              <label htmlFor="workspace-custom-icon" className="sr-only">
                自定义徽章字符标识
              </label>
              <Smile
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle"
                aria-hidden="true"
              />
              <Input
                id="workspace-custom-icon"
                type="text"
                autoCorrect="off"
                spellCheck={false}
                disabled={!isOwner}
                value={icon.startsWith('emblem:') ? '' : icon}
                maxLength={24}
                onChange={(e) => setIcon(e.target.value || 'emblem:folio')}
                placeholder="或输入自定义字符，如 §、研发"
                className="pl-9 font-mono-tabular"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="md"
              disabled={!isOwner || icon === 'emblem:folio'}
              onClick={() => setIcon('emblem:folio')}
            >
              重置预设
            </Button>
          </div>
        </div>

        {/* Workspace Name */}
        <div>
          <label htmlFor="workspace-name-input" className="mb-1 block text-xs font-medium text-ink">
            空间名称
          </label>
          <div className="relative">
            <Building2
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle"
              aria-hidden="true"
            />
            <Input
              id="workspace-name-input"
              type="text"
              disabled={!isOwner}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              placeholder="例如：研发工程院知识库"
              required
              className="pl-9"
            />
          </div>
        </div>

        {/* Workspace Slug */}
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="block text-xs font-medium text-ink">空间唯一标识 (Slug)</label>
            <span className="text-[10.5px] text-ink-subtle">系统唯一访问路由命名空间</span>
          </div>
          <div className="relative flex items-center gap-2">
            <div className="relative flex-1">
              <Hash
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle"
              />
              <Input
                type="text"
                value={currentWs.slug}
                readOnly
                className="cursor-default pl-9 font-mono-tabular text-ink-muted"
              />
            </div>
            <Button variant="outline" size="md" onClick={handleCopySlug}>
              {copiedSlug ? (
                <>
                  <Check size={12} className="text-status-ready" />
                  <span className="text-status-ready">已复制</span>
                </>
              ) : (
                <>
                  <Copy size={12} />
                  <span>复制 Slug</span>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Storage Quota via Radix Select */}
        {quotaKnown ? <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="block text-xs font-medium text-ink">
              附件存储上限
            </label>
            <span className="font-mono-tabular text-[10.5px] text-ink-muted">
              当前上限 {(currentQuotaBytes / (1024 * 1024)).toFixed(0)} MB
            </span>
          </div>
          <Select
            value={String(quotaBytes)}
            onValueChange={(v) => setQuotaBytes(Number(v))}
            disabled={!isOwner}
          >
            <SelectTrigger ref={quotaRef} aria-label="附件存储上限">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {QUOTA_PRESETS.map((preset) => (
                <SelectItem key={preset.bytes} value={String(preset.bytes)}>
                  {preset.label}
                </SelectItem>
              ))}
              {!QUOTA_PRESETS.some((p) => p.bytes === quotaBytes) && (
                <SelectItem value={String(quotaBytes)}>
                  自定义 ({(quotaBytes / (1024 * 1024)).toFixed(0)} MB)
                </SelectItem>
              )}
            </SelectContent>
          </Select>
          <p className="mt-1 text-[11px] text-ink-subtle">
            新文件超过存储上限时不能上传；只有空间所有者可调整。
          </p>
        </div> : (
          <p role="status" className="text-xs leading-6 text-ink-muted">
            {quotaAvailability === 'ready' ? '附件存储上限暂不可用。' : teamRequirement(quotaAvailability, '查看存储上限')}
          </p>
        )}

        {/* Save Bar */}
        <div className="flex items-center justify-between border-t border-line pt-4">
          <div className="text-xs text-ink-muted">
            {hasChanges ? (
              <span className="flex items-center gap-1 font-medium text-status-wip">
                <Sparkles size={13} /> 检测到未保存的修改
              </span>
            ) : (
              '属性已是最新'
            )}
          </div>
          <Button type="submit" variant="accent" disabled={!isOwner || saving || !hasChanges}>
            {saving ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>保存中…</span>
              </>
            ) : (
              <span>保存空间设置</span>
            )}
          </Button>
        </div>
      </form>

      {isOwner && (
        <section aria-label="删除工作空间" className="space-y-3 border-t border-line pt-4">
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-xs font-semibold text-ink">删除工作空间</h4>
            {!confirmDelete && (
              <Button variant="destructive-outline" size="sm" onClick={() => setConfirmDelete(true)}>
                删除…
              </Button>
            )}
          </div>
          {confirmDelete && (
            <div className="space-y-3 pb-1">
              <p className="text-xs leading-relaxed text-ink-muted">空间和其中的文稿将永久删除。</p>
              <label className="block space-y-1.5 text-xs text-ink-muted">
                <span>输入空间标识 <code className="select-all text-ink">{currentWs.slug}</code></span>
                <Input type="text" value={confirmSlugInput} onChange={(event) => setConfirmSlugInput(event.target.value)} className="font-mono-tabular" autoFocus />
              </label>
              {dangerError && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{dangerError}</p>}
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" disabled={isDeleting} onClick={() => {
                  setConfirmDelete(false);
                  setConfirmSlugInput('');
                  setDangerError('');
                }}>取消</Button>
                <Button variant="destructive" size="sm" onClick={handleDeleteWorkspace} disabled={confirmSlugInput.trim() !== currentWs.slug || isDeleting}>
                  {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                  {isDeleting ? '正在删除…' : '永久删除'}
                </Button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
