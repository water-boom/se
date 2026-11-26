import React, { useState, useEffect } from 'react';
import { User, Mail, Sparkles, Check, AlertCircle, Loader2, Image as ImageIcon, Monitor, Sun, Moon } from 'lucide-react';
import { UserProfile } from '@syncnote/shared';
import { apiClient } from '../../../services/apiClient';
import { ThemePreference, useTheme } from '../../../stores/themeStore';

export interface ProfileSettingsProps {
  initialUser?: UserProfile | null;
  onProfileUpdated?: (user: UserProfile) => void;
}

const AVATAR_PRESETS = [
  { url: '/avatars/slate.svg', label: '炭黑罗盘' },
  { url: '/avatars/orange.svg', label: '朱砂手稿' },
  { url: '/avatars/blue.svg', label: '石青架构' },
  { url: '/avatars/green.svg', label: '青瓷指南' },
  { url: '/avatars/purple.svg', label: '暮紫协同' },
  { url: '/avatars/pink.svg', label: '暖赭矩阵' },
];

export const ProfileSettings: React.FC<ProfileSettingsProps> = ({
  initialUser,
  onProfileUpdated,
}) => {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(
    initialUser || apiClient.getCurrentUser(),
  );
  const [username, setUsername] = useState(currentUser?.username || '');
  const [avatarUrl, setAvatarUrl] = useState(currentUser?.avatarUrl || '');
  const [showCustomAvatarUrl, setShowCustomAvatarUrl] = useState(false);
  const { preference: themePref, system: systemTheme, setPreference: setThemePref } = useTheme();
  const [loading, setLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (initialUser) {
      setCurrentUser(initialUser);
      setUsername(initialUser.username || '');
      setAvatarUrl(initialUser.avatarUrl || '');
    } else {
      const u = apiClient.getCurrentUser();
      if (u) {
        setCurrentUser(u);
        setUsername(u.username || '');
        setAvatarUrl(u.avatarUrl || '');
      } else {
        apiClient
          .ensureAuth()
          .then(({ user }) => {
            setCurrentUser(user);
            setUsername(user.username || '');
            setAvatarUrl(user.avatarUrl || '');
          })
          .catch(() => {});
      }
    }
  }, [initialUser]);

  const hasChanges =
    username.trim() !== (currentUser?.username || '') ||
    (avatarUrl.trim() || null) !== (currentUser?.avatarUrl || null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const trimmedName = username.trim();
    if (!trimmedName) {
      setErrorMsg('用户名不能为空');
      return;
    }

    setLoading(true);
    try {
      const updated = await apiClient.updateProfile({
        username: trimmedName,
        avatarUrl: avatarUrl.trim() ? avatarUrl.trim() : null,
      });
      setCurrentUser(updated);
      setUsername(updated.username);
      setAvatarUrl(updated.avatarUrl || '');
      setSuccessMsg('个人资料已成功保存');
      if (onProfileUpdated) {
        onProfileUpdated(updated);
      }
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err: any) {
      setErrorMsg(err.message || '更新个人资料失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  const previewAvatar =
    avatarUrl.trim() ||
    '/avatars/blue.svg';

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-semibold text-[var(--nt-ink)]">个人基本资料</h3>
        <p className="text-xs text-[var(--nt-muted)] mt-1">
          更新您的公开显示名称与团队协作头像，更改将即时同步至所有工作空间。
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

      <form onSubmit={handleSave} className="space-y-5">
        {/* Avatar Section */}
        <div>
          <label className="block text-xs font-medium text-[var(--nt-ink)] mb-2">
            用户头像
          </label>
          <div className="flex items-center gap-4">
            <div className="relative group flex-shrink-0">
              <img
                src={previewAvatar}
                alt="头像预览"
                className="w-12 h-12 rounded-full border border-[var(--nt-line-strong)] object-cover bg-[var(--nt-surface)]"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = '/avatars/slate.svg';
                }}
              />
            </div>

            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-[var(--nt-muted)] mb-2">选择几何徽章头像</div>
              <div className="flex flex-wrap items-center gap-2">
                {AVATAR_PRESETS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    title={preset.label}
                    onClick={() => {
                      setAvatarUrl(preset.url);
                      setErrorMsg('');
                    }}
                    className={`w-7 h-7 rounded-full border overflow-hidden transition-all ${
                      avatarUrl === preset.url
                        ? 'border-[var(--nt-accent)] ring-2 ring-[var(--nt-accent-soft)] scale-105'
                        : 'border-[var(--nt-line)] hover:border-[var(--nt-line-strong)]'
                    }`}
                  >
                    <img src={preset.url} alt={preset.label} className="w-full h-full object-cover" />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowCustomAvatarUrl((prev) => !prev)}
                  className="text-[11px] text-[var(--nt-muted)] hover:text-[var(--nt-ink)] px-2 py-1 rounded-[5px] hover:bg-[var(--nt-hover)] transition-colors"
                >
                  {showCustomAvatarUrl ? '收起链接' : '自定义链接…'}
                </button>
              </div>
            </div>
          </div>

          {showCustomAvatarUrl && (
            <div className="mt-3">
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[var(--nt-subtle)]">
                  <ImageIcon size={14} />
                </div>
                <input
                  type="url"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="输入自定义头像图片 URL (https://...)"
                  className="nt-input w-full pl-9 pr-14 py-1.5 text-xs"
                />
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-xs text-[var(--nt-subtle)] hover:text-[var(--nt-accent)] transition-colors"
                    title="清除头像"
                  >
                    清除
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Username */}
        <div>
          <label className="block text-xs font-medium text-[var(--nt-ink)] mb-1">
            显示名称 (Username)
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[var(--nt-subtle)]">
              <User size={14} />
            </div>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              maxLength={50}
              placeholder="请输入您的昵称或名字"
              required
              className="nt-input w-full pl-9 pr-3 py-1.5 text-xs"
            />
          </div>
        </div>

        {/* Email (Read-Only) */}
        <div>
          <label className="block text-xs font-medium text-[var(--nt-ink)] mb-1">
            注册邮箱 (只读)
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[var(--nt-subtle)]">
              <Mail size={14} />
            </div>
            <input
              type="email"
              value={currentUser?.email || ''}
              disabled
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[var(--nt-surface)] border border-[var(--nt-line)] text-[var(--nt-muted)] rounded-lg cursor-not-allowed select-none"
            />
          </div>
          <p className="text-[11px] text-[var(--nt-subtle)] mt-1">
            主登录邮箱作为租户唯一标识，暂不支持自主变更。
          </p>
        </div>

        {/* Appearance Theme (3-state: System / Light / Dark) */}
        <div className="pt-2 border-t border-[var(--nt-line)]">
          <label className="block text-xs font-medium text-[var(--nt-ink)] mb-1.5">
            界面外观主题 (Color Scheme)
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'system', label: `跟随系统 (${systemTheme === 'dark' ? '当前深色' : '当前浅色'})`, icon: Monitor },
                { id: 'light', label: '浅色纸面', icon: Sun },
                { id: 'dark', label: '深邃夜间', icon: Moon },
              ] as Array<{ id: ThemePreference; label: string; icon: typeof Sun }>
            ).map((opt) => {
              const Icon = opt.icon;
              const active = themePref === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setThemePref(opt.id)}
                  className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-center gap-1.5 transition-colors ${
                    active
                      ? 'border-[var(--nt-accent)] bg-[var(--nt-accent-soft)] text-[var(--nt-accent)] font-semibold'
                      : 'border-[var(--nt-line)] bg-[var(--nt-canvas)] text-[var(--nt-muted)] hover:bg-[var(--nt-hover)]'
                  }`}
                >
                  <Icon size={13} />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Submit */}
        <div className="flex items-center justify-between pt-4 border-t border-[var(--nt-line)]">
          <div className="text-xs text-[var(--nt-muted)]">
            {hasChanges ? (
              <span className="text-amber-500 font-medium flex items-center gap-1">
                <Sparkles size={13} /> 检测到未保存的修改
              </span>
            ) : (
              '资料已是最新'
            )}
          </div>
          <button
            type="submit"
            disabled={loading || !hasChanges}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--nt-accent-btn)] hover:bg-[var(--nt-accent-btn-hover)] text-white text-xs font-medium rounded-md disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {loading ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>保存中...</span>
              </>
            ) : (
              <span>保存个人资料</span>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
