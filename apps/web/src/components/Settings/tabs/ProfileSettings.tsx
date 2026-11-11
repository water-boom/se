import React, { useState, useEffect } from 'react';
import { User, Mail, Sparkles, Check, AlertCircle, Loader2, Image as ImageIcon } from 'lucide-react';
import { UserProfile } from '@syncnote/shared';
import { apiClient } from '../../../services/apiClient';

export interface ProfileSettingsProps {
  initialUser?: UserProfile | null;
  onProfileUpdated?: (user: UserProfile) => void;
}

const AVATAR_PRESETS = [
  'https://api.dicebear.com/7.x/avataaars/svg?seed=alex',
  'https://api.dicebear.com/7.x/avataaars/svg?seed=felix',
  'https://api.dicebear.com/7.x/avataaars/svg?seed=sarah',
  'https://api.dicebear.com/7.x/bottts/svg?seed=techie',
  'https://api.dicebear.com/7.x/lorelei/svg?seed=clever',
  'https://api.dicebear.com/7.x/notionists/svg?seed=writer',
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
    `https://api.dicebear.com/7.x/avataaars/svg?seed=${username.trim() || 'user'}`;

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-base font-semibold text-[#37352f]">个人基本资料</h3>
        <p className="text-xs text-[#37352f]/60 mt-1">
          更新您的公开显示名称与团队协作头像，更改将即时同步至所有工作空间。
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

      <form onSubmit={handleSave} className="space-y-5">
        {/* Avatar Section */}
        <div>
          <label className="block text-xs font-medium text-[#37352f] mb-2">
            用户头像
          </label>
          <div className="flex items-center gap-4">
            <div className="relative group">
              <img
                src={previewAvatar}
                alt="头像预览"
                className="w-14 h-14 rounded-full border border-[#e9e7e4] object-cover bg-[#f7f6f3]"
                onError={(e) => {
                  (e.target as HTMLImageElement).src =
                    'https://api.dicebear.com/7.x/avataaars/svg?seed=fallback';
                }}
              />
            </div>

            <div className="flex-1">
              <div className="text-[11px] text-[#37352f]/60 mb-2">推荐预设头像：</div>
              <div className="flex flex-wrap gap-2">
                {AVATAR_PRESETS.map((preset, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setAvatarUrl(preset);
                      setErrorMsg('');
                    }}
                    className={`w-7 h-7 rounded-full border overflow-hidden transition-colors ${
                      avatarUrl === preset
                        ? 'border-[#2383e2] ring-2 ring-[#2383e2]/20'
                        : 'border-transparent hover:border-[#e9e7e4]'
                    }`}
                  >
                    <img src={preset} alt={`预设 ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-3">
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#37352f]/40">
                <ImageIcon size={14} />
              </div>
              <input
                type="url"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="或输入自定义网络头像图片 URL (https://...)"
                className="w-full pl-9 pr-14 py-1.5 text-xs border border-[#e9e7e4] rounded outline-none focus:border-[#2383e2] text-[#37352f] placeholder-[#37352f]/40 bg-white"
              />
              {avatarUrl && (
                <button
                  type="button"
                  onClick={() => setAvatarUrl('')}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-xs text-[#37352f]/40 hover:text-red-500 transition-colors"
                  title="清除头像"
                >
                  清除
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Username */}
        <div>
          <label className="block text-xs font-medium text-[#37352f] mb-1">
            显示名称 (Username)
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#37352f]/40">
              <User size={14} />
            </div>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              maxLength={50}
              placeholder="请输入您的昵称或名字"
              required
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-[#e9e7e4] rounded outline-none focus:border-[#2383e2] text-[#37352f] placeholder-[#37352f]/40 bg-white"
            />
          </div>
        </div>

        {/* Email (Read-Only) */}
        <div>
          <label className="block text-xs font-medium text-[#37352f] mb-1">
            注册邮箱 (只读)
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#37352f]/40">
              <Mail size={14} />
            </div>
            <input
              type="email"
              value={currentUser?.email || ''}
              disabled
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#f7f6f3] border border-[#e9e7e4] text-[#37352f]/50 rounded cursor-not-allowed select-none"
            />
          </div>
          <p className="text-[11px] text-[#37352f]/40 mt-1">
            主登录邮箱作为租户唯一标识，暂不支持自主变更。
          </p>
        </div>

        {/* Submit */}
        <div className="flex items-center justify-between pt-4 border-t border-[#e9e7e4]">
          <div className="text-xs text-[#37352f]/50">
            {hasChanges ? (
              <span className="text-amber-600 font-medium flex items-center gap-1">
                <Sparkles size={13} /> 检测到未保存的修改
              </span>
            ) : (
              '资料已是最新'
            )}
          </div>
          <button
            type="submit"
            disabled={loading || !hasChanges}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#2383e2] text-white text-xs font-medium rounded hover:bg-[#1a73e8] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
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
