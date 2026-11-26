import React, { useState, useEffect } from 'react';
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
} from 'lucide-react';
import { UserRole, WorkspaceSummary } from '@syncnote/shared';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { apiClient } from '../../../services/apiClient';

export interface WorkspaceGeneralProps {
  workspace?: WorkspaceSummary | null;
  onWorkspaceUpdated?: (ws: WorkspaceSummary) => void;
  onWorkspaceDeleted?: (wsId: string) => void;
}

const EMOJI_PRESETS = [
  '🚀', '📚', '💡', '🛠️', '🎯', '🎨',
  '🏢', '⚡', '🌟', '📦', '💻', '🔬',
  '📝', '📁', '🌐', '💼', '🔒', '🏷️',
];

const DEFAULT_QUOTA_BYTES = 1024 * 1024 * 1024;
const QUOTA_PRESETS = [
  { label: '512 MB', bytes: 512 * 1024 * 1024 },
  { label: '1 GB (默认)', bytes: 1024 * 1024 * 1024 },
  { label: '2 GB', bytes: 2 * 1024 * 1024 * 1024 },
  { label: '5 GB', bytes: 5 * 1024 * 1024 * 1024 },
  { label: '10 GB', bytes: 10 * 1024 * 1024 * 1024 },
];

export const WorkspaceGeneral: React.FC<WorkspaceGeneralProps> = ({
  workspace: propWorkspace,
  onWorkspaceUpdated,
  onWorkspaceDeleted,
}) => {
  const currentWs = propWorkspace || kbStore.getActiveWorkspace();
  const [name, setName] = useState(currentWs?.name || '');
  const [icon, setIcon] = useState(currentWs?.icon || '🚀');
  const [quotaBytes, setQuotaBytes] = useState<number>(
    Number(currentWs?.storageQuotaBytes || DEFAULT_QUOTA_BYTES),
  );
  const [copiedSlug, setCopiedSlug] = useState(false);

  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Danger zone state
  const [confirmSlugInput, setConfirmSlugInput] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [dangerError, setDangerError] = useState('');

  useEffect(() => {
    if (currentWs) {
      setName(currentWs.name);
      setIcon(currentWs.icon || '🚀');
      setQuotaBytes(Number(currentWs.storageQuotaBytes || DEFAULT_QUOTA_BYTES));
      setConfirmSlugInput('');
    }
  }, [currentWs?.id, currentWs?.name, currentWs?.icon, currentWs?.storageQuotaBytes]);

  if (!currentWs) {
    return (
      <div className="p-8 text-center text-sm text-gray-500">
        未找到有效的工作空间上下文。
      </div>
    );
  }

  const currentUser = apiClient.getCurrentUser();
  const isOwner =
    currentWs.role === UserRole.OWNER ||
    (currentUser && currentWs.ownerId === currentUser.id);

  const currentQuotaBytes = Number(currentWs.storageQuotaBytes || DEFAULT_QUOTA_BYTES);
  const hasChanges =
    name.trim() !== currentWs.name ||
    (icon.trim() || '🚀') !== (currentWs.icon || '🚀') ||
    quotaBytes !== currentQuotaBytes;

  const handleCopySlug = async () => {
    if (!currentWs.slug) return;
    try {
      await navigator.clipboard.writeText(currentWs.slug);
      setCopiedSlug(true);
      setTimeout(() => setCopiedSlug(false), 2000);
    } catch {
      // fallback
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('工作空间名称不能为空');
      return;
    }

    setSaving(true);
    try {
      const updated = await kbStore.updateWorkspace(currentWs.id, {
        name: trimmedName,
        icon: icon.trim() || '🚀',
        storageQuotaBytes: quotaBytes,
      });
      if (updated) {
        setName(updated.name);
        setIcon(updated.icon || '🚀');
        setSuccessMsg('工作空间属性已成功更新并生效');
        if (onWorkspaceUpdated) {
          onWorkspaceUpdated(updated);
        }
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
      setDangerError('仅工作空间所有者 (Owner) 具有解散空间的权限');
      return;
    }

    if (confirmSlugInput.trim() !== currentWs.slug) {
      setDangerError('输入的空间 Slug 标识符不匹配，解散中止');
      return;
    }

    setIsDeleting(true);
    setDangerError('');
    try {
      await kbStore.deleteWorkspace(currentWs.id);
      if (onWorkspaceDeleted) {
        onWorkspaceDeleted(currentWs.id);
      }
    } catch (err: any) {
      setDangerError(err.message || '解散空间失败，请稍后重试');
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Description */}
      <div>
        <h3 className="text-base font-semibold text-[var(--nt-ink)]">空间通用属性设置</h3>
        <p className="text-xs text-[var(--nt-muted)] mt-1">
          配置当前工作空间的公开标识、图标及基本属性，所有变更对空间内全部成员实时同步。
        </p>
      </div>

      {successMsg && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs rounded-lg animate-in fade-in">
          <Check size={14} className="flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs rounded-lg animate-in fade-in">
          <AlertCircle size={14} className="flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* General Settings Form */}
      <form onSubmit={handleSave} className="space-y-5">
        {/* Workspace Icon / Emoji Picker */}
        <div>
          <label className="block text-xs font-medium text-[var(--nt-ink)] mb-2">
            空间图标 (Emoji / 标志)
          </label>
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-[var(--nt-surface)] border border-[var(--nt-line)] flex items-center justify-center text-2xl flex-shrink-0 select-none">
              {icon || '🚀'}
            </div>

            <div className="flex-1">
              <div className="text-[11px] text-[var(--nt-muted)] mb-2">选择常用预设图标：</div>
              <div className="flex flex-wrap gap-1.5">
                {EMOJI_PRESETS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      setIcon(emoji);
                      setErrorMsg('');
                    }}
                    className={`w-7 h-7 rounded-md flex items-center justify-center text-sm transition-colors ${
                      icon === emoji
                        ? 'bg-[var(--nt-accent-soft)] ring-1 ring-[var(--nt-accent)]'
                        : 'bg-[var(--nt-surface)] hover:bg-[var(--nt-hover)] border border-[var(--nt-line)]'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <div className="relative flex-1 max-w-xs">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[var(--nt-subtle)]">
                <Smile size={14} />
              </div>
              <input
                type="text"
                value={icon}
                maxLength={10}
                onChange={(e) => setIcon(e.target.value)}
                placeholder="或输入自定义 Emoji / 符号..."
                className="nt-input w-full pl-9 pr-3 py-1.5 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => setIcon('🚀')}
              className="px-2.5 py-1.5 text-xs text-[var(--nt-muted)] hover:text-[var(--nt-ink)] hover:bg-[var(--nt-hover)] rounded-md border border-[var(--nt-line)] transition-colors"
            >
              重置预设
            </button>
          </div>
        </div>

        {/* Workspace Name */}
        <div>
          <label className="block text-xs font-medium text-[var(--nt-ink)] mb-1">
            空间名称
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[var(--nt-subtle)]">
              <Building2 size={14} />
            </div>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              placeholder="例如：市场运营团队知识库"
              required
              className="nt-input w-full pl-9 pr-3 py-1.5 text-xs"
            />
          </div>
        </div>

        {/* Workspace Slug (Unique identifier) */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-xs font-medium text-[var(--nt-ink)]">
              空间唯一标识 (Slug)
            </label>
            <span className="text-[10px] text-[var(--nt-subtle)]">系统唯一物理访问凭证</span>
          </div>
          <div className="relative flex items-center">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[var(--nt-subtle)]">
              <Hash size={14} />
            </div>
            <input
              type="text"
              value={currentWs.slug}
              readOnly
              className="w-full pl-9 pr-24 py-1.5 text-xs bg-[var(--nt-surface)] border border-[var(--nt-line)] text-[var(--nt-muted)] rounded-lg font-mono select-all cursor-default"
            />
            <button
              type="button"
              onClick={handleCopySlug}
              className="absolute right-1 px-2 py-0.5 text-xs text-[var(--nt-muted)] hover:text-[var(--nt-ink)] hover:bg-[var(--nt-canvas)] rounded border border-[var(--nt-line)] flex items-center gap-1 transition-colors"
            >
              {copiedSlug ? (
                <>
                  <Check size={11} className="text-emerald-500" />
                  <span className="text-emerald-500 font-medium text-[11px]">已复制</span>
                </>
              ) : (
                <>
                  <Copy size={11} />
                  <span className="text-[11px]">复制 Slug</span>
                </>
              )}
            </button>
          </div>
          <p className="text-[11px] text-[var(--nt-subtle)] mt-1">
            空间 Slug 注册后作为知识库 URL 与 API 路由唯一路由命名空间，受全局唯一性约束。
          </p>
        </div>

        {/* Workspace Storage Quota */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="ws-storage-quota" className="block text-xs font-medium text-[var(--nt-ink)]">
              附件存储硬配额 (Storage Quota)
            </label>
            <span className="text-[10px] text-[var(--nt-muted)] font-mono">
              当前上限 {(quotaBytes / (1024 * 1024)).toFixed(0)} MB
            </span>
          </div>
          <select
            id="ws-storage-quota"
            value={quotaBytes}
            disabled={!isOwner}
            onChange={(e) => setQuotaBytes(Number(e.target.value))}
            className="nt-input w-full px-3 py-1.5 text-xs disabled:opacity-60"
          >
            {QUOTA_PRESETS.map((preset) => (
              <option key={preset.bytes} value={preset.bytes}>
                {preset.label}
              </option>
            ))}
            {!QUOTA_PRESETS.some((p) => p.bytes === quotaBytes) && (
              <option value={quotaBytes}>
                自定义 ({(quotaBytes / (1024 * 1024)).toFixed(0)} MB)
              </option>
            )}
          </select>
          <p className="text-[11px] text-[var(--nt-subtle)] mt-1">
            非秒传附件上传超过空间上限时将在预签名阶段被后端硬拦截；仅空间所有者可调整。
          </p>
        </div>

        {/* Save Bar */}
        <div className="flex items-center justify-between pt-4 border-t border-[var(--nt-line)]">
          <div className="text-xs text-[var(--nt-muted)]">
            {hasChanges ? (
              <span className="text-amber-500 font-medium flex items-center gap-1">
                <Sparkles size={13} /> 检测到未保存的修改
              </span>
            ) : (
              '属性已是最新'
            )}
          </div>
          <button
            type="submit"
            disabled={saving || !hasChanges}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--nt-accent-btn)] hover:bg-[var(--nt-accent-btn-hover)] text-white text-xs font-medium rounded-md disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {saving ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>保存中...</span>
              </>
            ) : (
              <span>保存空间设置</span>
            )}
          </button>
        </div>
      </form>

      {/* Workspace Dissolution Section */}
      <div className="pt-6 border-t border-[var(--nt-line)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-semibold text-[var(--nt-ink)]">解散工作空间</h4>
            <p className="text-[11.5px] text-[var(--nt-muted)] mt-1 leading-relaxed">
              注销后，当前空间内的全部文稿、版本记录与成员协作关系将被永久移除，无法恢复。
            </p>
          </div>
        </div>

        {!isOwner ? (
          <div className="px-3 py-2 bg-[var(--nt-sidebar)] border border-[var(--nt-line)] text-[var(--nt-muted)] text-xs rounded-[7px]">
            当前权限为 <strong className="text-[var(--nt-ink)]">{currentWs.role}</strong>，仅空间所有者可执行解散操作。
          </div>
        ) : (
          <div className="space-y-2.5 pt-1">
            <div className="text-xs text-[var(--nt-muted)]">
              请输入工作空间标识{' '}
              <code className="px-1.5 py-0.5 bg-[var(--nt-sidebar)] border border-[var(--nt-line)] rounded-[4px] font-mono-tabular text-[var(--nt-ink)] select-all">
                {currentWs.slug}
              </code>{' '}
              以确认：
            </div>

            {dangerError && (
              <div className="flex items-center gap-1.5 text-xs text-[var(--nt-accent)] font-medium">
                <AlertCircle size={14} />
                <span>{dangerError}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="text"
                value={confirmSlugInput}
                onChange={(e) => setConfirmSlugInput(e.target.value)}
                placeholder={`输入 "${currentWs.slug}"`}
                className="nt-input px-2.5 py-1.5 text-xs font-mono-tabular flex-1"
              />
              <button
                type="button"
                onClick={handleDeleteWorkspace}
                disabled={confirmSlugInput.trim() !== currentWs.slug || isDeleting}
                className="flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[var(--nt-accent-btn)] hover:bg-[var(--nt-accent-btn-hover)] text-white rounded-[6px] text-xs font-medium disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                {isDeleting ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    <span>解散中…</span>
                  </>
                ) : (
                  <>
                    <Trash2 size={13} />
                    <span>确认解散空间</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
