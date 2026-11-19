import React, { useState, useEffect } from 'react';
import {
  Building2,
  Smile,
  Copy,
  Check,
  AlertTriangle,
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

export const WorkspaceGeneral: React.FC<WorkspaceGeneralProps> = ({
  workspace: propWorkspace,
  onWorkspaceUpdated,
  onWorkspaceDeleted,
}) => {
  const currentWs = propWorkspace || kbStore.getActiveWorkspace();
  const [name, setName] = useState(currentWs?.name || '');
  const [icon, setIcon] = useState(currentWs?.icon || '🚀');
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
      setConfirmSlugInput('');
    }
  }, [currentWs?.id, currentWs?.name, currentWs?.icon]);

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

  const hasChanges =
    name.trim() !== currentWs.name ||
    (icon.trim() || '🚀') !== (currentWs.icon || '🚀');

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
        <h3 className="text-base font-semibold text-[#263c35]">空间通用属性设置</h3>
        <p className="text-xs text-[#263c35]/60 mt-1">
          配置当前工作空间的公开标识、图标及基本属性，所有变更对空间内全部成员实时同步。
        </p>
      </div>

      {successMsg && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded animate-in fade-in">
          <Check size={14} className="text-emerald-600 flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded animate-in fade-in">
          <AlertCircle size={14} className="text-red-500 flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* General Settings Form */}
      <form onSubmit={handleSave} className="space-y-5">
        {/* Workspace Icon / Emoji Picker */}
        <div>
          <label className="block text-xs font-medium text-[#263c35] mb-2">
            空间图标 (Emoji / 标志)
          </label>
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded bg-[#f2f5f0] border border-[#dfe7e0] flex items-center justify-center text-2xl flex-shrink-0 select-none">
              {icon || '🚀'}
            </div>

            <div className="flex-1">
              <div className="text-[11px] text-[#263c35]/60 mb-2">选择常用预设图标：</div>
              <div className="flex flex-wrap gap-1.5">
                {EMOJI_PRESETS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      setIcon(emoji);
                      setErrorMsg('');
                    }}
                    className={`w-7 h-7 rounded flex items-center justify-center text-sm transition-colors ${
                      icon === emoji
                        ? 'bg-[#e5eee7] ring-1 ring-[#263c35]/30'
                        : 'bg-white hover:bg-[#e5eee7] border border-[#dfe7e0]'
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
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#263c35]/40">
                <Smile size={14} />
              </div>
              <input
                type="text"
                value={icon}
                maxLength={10}
                onChange={(e) => setIcon(e.target.value)}
                placeholder="或输入自定义 Emoji / 符号..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-[#dfe7e0] rounded outline-none focus:border-[#287d67] text-[#263c35] bg-white placeholder-[#263c35]/40"
              />
            </div>
            <button
              type="button"
              onClick={() => setIcon('🚀')}
              className="px-2.5 py-1.5 text-xs text-[#263c35]/70 hover:text-[#263c35] hover:bg-[#e5eee7] rounded border border-[#dfe7e0] transition-colors"
            >
              重置预设
            </button>
          </div>
        </div>

        {/* Workspace Name */}
        <div>
          <label className="block text-xs font-medium text-[#263c35] mb-1">
            空间名称
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#263c35]/40">
              <Building2 size={14} />
            </div>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              placeholder="例如：市场运营团队知识库"
              required
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-[#dfe7e0] rounded outline-none focus:border-[#287d67] text-[#263c35] bg-white placeholder-[#263c35]/40"
            />
          </div>
        </div>

        {/* Workspace Slug (Unique identifier) */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-xs font-medium text-[#263c35]">
              空间唯一标识 (Slug)
            </label>
            <span className="text-[10px] text-[#263c35]/40">系统唯一物理访问凭证</span>
          </div>
          <div className="relative flex items-center">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#263c35]/40">
              <Hash size={14} />
            </div>
            <input
              type="text"
              value={currentWs.slug}
              readOnly
              className="w-full pl-9 pr-24 py-1.5 text-xs bg-[#f2f5f0] border border-[#dfe7e0] text-[#263c35]/70 rounded font-mono select-all cursor-default"
            />
            <button
              type="button"
              onClick={handleCopySlug}
              className="absolute right-1 px-2 py-0.5 text-xs text-[#263c35]/70 hover:text-[#263c35] hover:bg-white rounded border border-[#dfe7e0] flex items-center gap-1 transition-colors"
            >
              {copiedSlug ? (
                <>
                  <Check size={11} className="text-emerald-600" />
                  <span className="text-emerald-600 font-medium text-[11px]">已复制</span>
                </>
              ) : (
                <>
                  <Copy size={11} />
                  <span className="text-[11px]">复制 Slug</span>
                </>
              )}
            </button>
          </div>
          <p className="text-[11px] text-[#263c35]/40 mt-1">
            空间 Slug 注册后作为知识库 URL 与 API 路由唯一路由命名空间，受全局唯一性约束。
          </p>
        </div>

        {/* Save Bar */}
        <div className="flex items-center justify-between pt-4 border-t border-[#dfe7e0]">
          <div className="text-xs text-[#263c35]/50">
            {hasChanges ? (
              <span className="text-amber-600 font-medium flex items-center gap-1">
                <Sparkles size={13} /> 检测到未保存的修改
              </span>
            ) : (
              '属性已是最新'
            )}
          </div>
          <button
            type="submit"
            disabled={saving || !hasChanges}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#287d67] text-white text-xs font-medium rounded hover:bg-[#1e6754] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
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

      {/* Danger Zone (危险区域) */}
      <div className="pt-5 border-t border-red-200/60">
        <div className="border border-red-200 rounded bg-red-50/30 p-4 space-y-3">
          <div className="flex items-center gap-2 text-red-700">
            <AlertTriangle size={16} />
            <h4 className="text-xs font-semibold">危险操作区域 (Danger Zone)</h4>
          </div>

          <p className="text-[11px] text-[#263c35]/80 leading-relaxed">
            永久解散注销此工作空间。解散后，该工作空间下的所有文档、目录树结构、历史版本快照、批注与成员协作关系将被
            <span className="text-red-600 font-semibold">永久彻底抹除且不可撤销</span>。请务必确认已提前备份关键知识资产。
          </p>

          {!isOwner ? (
            <div className="px-3 py-2 bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded">
              当前用户在该空间的权限为 <strong>{currentWs.role}</strong>，仅空间所有者 (Owner) 具有解散空间的最高权限。
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              <div className="text-xs text-[#263c35]">
                为防误触，请输入当前工作空间 Slug 标识符以确认解散：
                <code className="ml-1 px-1.5 py-0.5 bg-white border border-[#dfe7e0] rounded font-mono text-red-600 font-semibold select-all">
                  {currentWs.slug}
                </code>
              </div>

              {dangerError && (
                <div className="flex items-center gap-1.5 text-xs text-red-600 font-medium">
                  <AlertCircle size={14} />
                  <span>{dangerError}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  value={confirmSlugInput}
                  onChange={(e) => setConfirmSlugInput(e.target.value)}
                  placeholder={`在此输入完整 "${currentWs.slug}"`}
                  className="px-2.5 py-1.5 text-xs bg-white border border-red-300 rounded outline-none focus:border-red-500 font-mono flex-1 text-[#263c35]"
                />
                <button
                  type="button"
                  onClick={handleDeleteWorkspace}
                  disabled={confirmSlugInput.trim() !== currentWs.slug || isDeleting}
                  className="flex items-center justify-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {isDeleting ? (
                    <>
                      <Loader2 size={13} className="animate-spin" />
                      <span>正在解散...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 size={13} />
                      <span>永久解散该空间</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
