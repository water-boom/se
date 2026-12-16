import React, { useState, useEffect } from 'react';
import {
  User,
  Mail,
  Sparkles,
  Check,
  AlertCircle,
  Loader2,
  Image as ImageIcon,
  Monitor,
  Sun,
  Moon,
} from 'lucide-react';
import { UserProfile } from '@syncnote/shared';
import { apiClient } from '../../../services/apiClient';
import { ThemePreference, useTheme } from '../../../stores/themeStore';
import { Button, Input } from '../../ui';
import { cn } from '../../../lib/utils';

export interface ProfileSettingsProps {
  initialUser?: UserProfile | null;
  onProfileUpdated?: (user: UserProfile) => void;
}

const AVATAR_PRESETS: Array<{ url: string; label: string; svg: React.ReactNode }> = [
  {
    url: '/avatars/slate.svg',
    label: '炭黑罗盘',
    svg: (
      <svg viewBox="0 0 80 80" className="h-full w-full" aria-hidden="true">
        <rect width="80" height="80" rx="40" fill="#191918" />
        <circle cx="40" cy="40" r="18" fill="none" stroke="#FAF9F6" strokeWidth="2.2" />
        <path d="M40 22v36M22 40h36" stroke="#FAF9F6" strokeWidth="1.6" strokeOpacity="0.5" />
        <circle cx="40" cy="40" r="5" fill="#DE6B4F" />
      </svg>
    ),
  },
  {
    url: '/avatars/orange.svg',
    label: '朱砂手稿',
    svg: (
      <svg viewBox="0 0 80 80" className="h-full w-full" aria-hidden="true">
        <rect width="80" height="80" rx="40" fill="#B8422C" />
        <rect x="26" y="25" width="28" height="30" rx="2" fill="none" stroke="#FAF9F6" strokeWidth="2.2" />
        <line x1="35" y1="25" x2="35" y2="55" stroke="#FAF9F6" strokeWidth="2" />
        <line x1="40" y1="35" x2="48" y2="35" stroke="#FAF9F6" strokeWidth="2" />
        <line x1="40" y1="43" x2="48" y2="43" stroke="#FAF9F6" strokeWidth="2" />
      </svg>
    ),
  },
  {
    url: '/avatars/blue.svg',
    label: '石青架构',
    svg: (
      <svg viewBox="0 0 80 80" className="h-full w-full" aria-hidden="true">
        <rect width="80" height="80" rx="40" fill="#3D4E5E" />
        <polygon points="40,22 57,33 40,44 23,33" fill="none" stroke="#FAF9F6" strokeWidth="2.2" strokeLinejoin="round" />
        <polyline points="23,41 40,52 57,41" fill="none" stroke="#FAF9F6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <polyline points="23,49 40,60 57,49" fill="none" stroke="#FAF9F6" strokeWidth="2" strokeOpacity="0.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    url: '/avatars/green.svg',
    label: '青瓷指南',
    svg: (
      <svg viewBox="0 0 80 80" className="h-full w-full" aria-hidden="true">
        <rect width="80" height="80" rx="40" fill="#2F6F4E" />
        <circle cx="40" cy="40" r="18" fill="none" stroke="#FAF9F6" strokeWidth="2.2" />
        <polygon points="48,32 43,43 32,48 37,37" fill="#FAF9F6" />
      </svg>
    ),
  },
  {
    url: '/avatars/purple.svg',
    label: '暮紫协同',
    svg: (
      <svg viewBox="0 0 80 80" className="h-full w-full" aria-hidden="true">
        <rect width="80" height="80" rx="40" fill="#6D5A6E" />
        <circle cx="40" cy="40" r="6" fill="#FAF9F6" />
        <ellipse cx="40" cy="40" rx="22" ry="9" transform="rotate(-28 40 40)" fill="none" stroke="#FAF9F6" strokeWidth="2" />
        <ellipse cx="40" cy="40" rx="22" ry="9" transform="rotate(32 40 40)" fill="none" stroke="#FAF9F6" strokeWidth="2" strokeOpacity="0.65" />
      </svg>
    ),
  },
  {
    url: '/avatars/pink.svg',
    label: '暖赭矩阵',
    svg: (
      <svg viewBox="0 0 80 80" className="h-full w-full" aria-hidden="true">
        <rect width="80" height="80" rx="40" fill="#8B6F47" />
        <rect x="24" y="24" width="13" height="13" rx="1.5" fill="none" stroke="#FAF9F6" strokeWidth="2.2" />
        <rect x="43" y="24" width="13" height="13" rx="1.5" fill="#FAF9F6" fillOpacity="0.85" />
        <rect x="24" y="43" width="13" height="13" rx="1.5" fill="#FAF9F6" fillOpacity="0.45" />
        <rect x="43" y="43" width="13" height="13" rx="1.5" fill="none" stroke="#FAF9F6" strokeWidth="2.2" />
      </svg>
    ),
  },
];

export const ProfileSettings: React.FC<ProfileSettingsProps> = ({
  initialUser,
  onProfileUpdated,
}) => {
  const fallbackUser: UserProfile = {
    id: 'user-demo',
    username: '体验用户',
    email: 'demo@noter.app',
    avatarUrl: '/avatars/slate.svg',
    createdAt: new Date().toISOString(),
  };

  const [currentUser, setCurrentUser] = useState<UserProfile>(
    initialUser || apiClient.getCurrentUser() || fallbackUser,
  );
  const [username, setUsername] = useState(currentUser.username || fallbackUser.username);
  const [avatarUrl, setAvatarUrl] = useState(currentUser.avatarUrl || '/avatars/slate.svg');
  const [showCustomAvatarUrl, setShowCustomAvatarUrl] = useState(false);
  const { preference: themePref, system: systemTheme, setPreference: setThemePref } = useTheme();
  const [loading, setLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const resolvedUser = initialUser || apiClient.getCurrentUser();
    if (resolvedUser) {
      setCurrentUser(resolvedUser);
      setUsername(resolvedUser.username || fallbackUser.username);
      setAvatarUrl(resolvedUser.avatarUrl || '/avatars/slate.svg');
    } else if (apiClient.getToken()) {
      apiClient
        .ensureAuth()
        .then(({ user }) => {
          setCurrentUser(user);
          setUsername(user.username || fallbackUser.username);
          setAvatarUrl(user.avatarUrl || '/avatars/slate.svg');
        })
        .catch(() => {});
    }
  }, [initialUser]);

  const hasChanges =
    username.trim() !== (currentUser.username || '') ||
    (avatarUrl.trim() || '/avatars/slate.svg') !== (currentUser.avatarUrl || '/avatars/slate.svg');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const trimmedName = username.trim();
    if (!trimmedName) {
      setErrorMsg('显示名称不能为空');
      return;
    }

    setLoading(true);
    try {
      const updated = apiClient.getToken()
        ? await apiClient.updateProfile({
            username: trimmedName,
            avatarUrl: avatarUrl.trim() ? avatarUrl.trim() : null,
          })
        : {
            ...currentUser,
            username: trimmedName,
            avatarUrl: avatarUrl.trim() || '/avatars/slate.svg',
          };
      setCurrentUser(updated);
      setUsername(updated.username);
      setAvatarUrl(updated.avatarUrl || '/avatars/slate.svg');
      setSuccessMsg('个人资料已保存并同步');
      onProfileUpdated?.(updated);
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err: any) {
      setErrorMsg(err.message || '更新个人资料失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  const previewAvatar = avatarUrl.trim() || '/avatars/slate.svg';

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold tracking-tight text-ink">个人资料</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
          设置同事看到的名称、头像和你自己的阅读外观。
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

      <form onSubmit={handleSave} className="space-y-5">
        {/* Avatar Section */}
        <div>
          <label className="mb-2 block text-xs font-medium text-ink">用户头像</label>
          <div className="flex items-center gap-4">
            {(() => {
              const matchedPreset = AVATAR_PRESETS.find((p) => p.url === previewAvatar);
              if (matchedPreset) {
                return (
                  <div
                    role="img"
                    aria-label="头像预览"
                    className="h-12 w-12 shrink-0 overflow-hidden rounded-full border border-line-strong bg-surface"
                  >
                    {matchedPreset.svg}
                  </div>
                );
              }
              return (
                <img
                  src={previewAvatar}
                  alt="头像预览"
                  className="h-12 w-12 shrink-0 rounded-full border border-line-strong bg-surface object-cover"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = '/avatars/slate.svg';
                  }}
                />
              );
            })()}

            <div className="min-w-0 flex-1">
              <div className="mb-2 text-[11px] text-ink-muted">选择几何徽章头像</div>
              <div className="flex flex-wrap items-center gap-2">
                {AVATAR_PRESETS.map((preset) => {
                  const selected = previewAvatar === preset.url;
                  return (
                    <button
                      key={preset.url}
                      type="button"
                      title={preset.label}
                      aria-label={preset.label}
                      aria-pressed={selected}
                      onClick={() => {
                        setAvatarUrl(preset.url);
                        setErrorMsg('');
                      }}
                      className={cn(
                        'h-7 w-7 overflow-hidden rounded-full border transition-all',
                        selected
                          ? 'scale-105 border-accent ring-2 ring-accent/30'
                          : 'border-line hover:border-line-strong',
                      )}
                    >
                      {preset.svg}
                    </button>
                  );
                })}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowCustomAvatarUrl((prev) => !prev)}
                  className="h-7 px-2 text-[11px]"
                >
                  {showCustomAvatarUrl ? '收起链接' : '自定义链接…'}
                </Button>
              </div>
            </div>
          </div>

          {showCustomAvatarUrl && (
            <div className="relative mt-3">
              <ImageIcon
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle"
              />
              <Input
                aria-label="自定义头像图片链接"
                type="url"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="输入自定义头像图片 URL (https://...)"
                className="pl-9 pr-14"
              />
              {avatarUrl && (
                <button
                  type="button"
                  onClick={() => setAvatarUrl('/avatars/slate.svg')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-subtle hover:text-accent"
                >
                  重置
                </button>
              )}
            </div>
          )}
        </div>

        {/* Username */}
        <div>
          <label htmlFor="profile-display-name" className="mb-1 block text-xs font-medium text-ink">显示名称</label>
          <div className="relative">
            <User
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle"
            />
            <Input
              type="text"
              id="profile-display-name"
              autoComplete="nickname"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              maxLength={50}
              placeholder="请输入您的昵称或名字"
              required
              className="pl-9"
            />
          </div>
        </div>

        {/* Email (Read-Only) */}
        <div>
          <label htmlFor="profile-email" className="mb-1 block text-xs font-medium text-ink">注册邮箱（只读）</label>
          <div className="relative">
            <Mail
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle"
            />
            <Input
              type="email"
              id="profile-email"
              value={currentUser.email || fallbackUser.email}
              readOnly
              className="pl-9 select-none"
            />
          </div>
          <p className="mt-1 text-[11px] text-ink-subtle">
            主登录邮箱作为工作空间账号标识，不支持在此直接修改。
          </p>
        </div>

        {/* Appearance Theme (3-state) */}
        <div className="border-t border-line pt-4">
          <label className="mb-2 block text-xs font-medium text-ink">
            显示主题
          </label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="显示主题">
            {(
              [
                {
                  id: 'system',
                  label: `跟随系统 (${systemTheme === 'dark' ? '深色' : '浅色'})`,
                  icon: Monitor,
                },
                { id: 'light', label: '浅色', icon: Sun },
                { id: 'dark', label: '深色', icon: Moon },
              ] as Array<{ id: ThemePreference; label: string; icon: typeof Sun }>
            ).map((opt) => {
              const Icon = opt.icon;
              const active = themePref === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setThemePref(opt.id)}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs transition-colors',
                    active
                      ? 'border-accent-border bg-accent-soft font-semibold text-accent'
                      : 'border-line bg-surface text-ink-muted hover:bg-hover hover:text-ink',
                  )}
                >
                  <Icon size={14} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Submit */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          <div className="text-xs text-ink-muted">
            {hasChanges ? (
              <span className="flex items-center gap-1 font-medium text-status-wip">
                <Sparkles size={13} /> 有未保存的修改
              </span>
            ) : (
              '没有待保存的资料修改'
            )}
          </div>
          <Button type="submit" variant="accent" disabled={loading || !hasChanges}>
            {loading ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>保存中…</span>
              </>
            ) : (
              <span>保存个人资料</span>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
};
