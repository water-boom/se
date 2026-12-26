import React, { useState } from 'react';
import {
  KeyRound,
  Eye,
  EyeOff,
  Check,
  AlertCircle,
  Loader2,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '../../ui';
import { apiClient } from '../../../services/apiClient';

export interface SecuritySettingsProps {
  onSuccess?: () => void;
}

export const SecuritySettings: React.FC<SecuritySettingsProps> = ({ onSuccess }) => {
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showOld, setShowOld] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [loading, setLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Rules checks
  const isLengthValid = newPassword.length >= 8;
  const isDifferentFromOld = newPassword.length > 0 && oldPassword.length > 0 && newPassword !== oldPassword;
  const isMatchesConfirm = newPassword.length > 0 && newPassword === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!oldPassword) {
      setErrorMsg('请输入当前旧密码');
      return;
    }

    if (newPassword.length < 8) {
      setErrorMsg('新密码长度不能少于 8 位');
      return;
    }

    if (newPassword === oldPassword) {
      setErrorMsg('新密码不能与旧密码相同');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg('两次输入的新密码不一致');
      return;
    }

    setLoading(true);
    try {
      const res = await apiClient.updatePassword({
        oldPassword,
        newPassword,
      });

      setSuccessMsg(res.message || '密码已成功修改，请牢记您的新凭证');
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (onSuccess) {
        onSuccess();
      }
      setTimeout(() => setSuccessMsg(''), 6000);
    } catch (err: any) {
      setErrorMsg(err.message || '修改密码失败，请核对当前旧密码');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold tracking-tight text-ink">修改密码</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
          新密码至少 8 个字符，且不能与当前密码相同。
        </p>
      </div>

      {successMsg && (
        <div role="status" className="flex items-center gap-2 border-l-2 border-status-ready px-3 py-1 text-[13px] text-status-ready">
          <Check size={14} className="flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="flex items-center gap-2 border-l-2 border-rose-500/50 px-3 py-1 text-[13px] text-rose-700 dark:text-rose-300">
          <AlertCircle size={14} className="flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="max-w-[460px] space-y-4">
        {/* Old Password */}
        <div>
          <label htmlFor="password-old" className="mb-1 block text-[13px] font-medium text-ink">
            当前密码
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[var(--nt-subtle)]">
              <KeyRound size={14} />
            </div>
            <input
              id="password-old"
              autoComplete="current-password"
              type={showOld ? 'text' : 'password'}
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              placeholder="请输入当前正在使用的密码"
              required
              className="nt-input h-9 w-full pl-9 pr-10 py-1.5 text-xs"
            />
            <button
              type="button"
              aria-label={showOld ? '隐藏当前密码' : '显示当前密码'}
              aria-pressed={showOld}
              onClick={() => setShowOld(!showOld)}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-[var(--nt-subtle)] hover:text-[var(--nt-ink)] transition-colors"
            >
              {showOld ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>

        {/* New Password */}
        <div>
          <label htmlFor="password-new" className="mb-1 block text-[13px] font-medium text-ink">
            新密码
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[var(--nt-subtle)]">
              <KeyRound size={14} />
            </div>
            <input
              id="password-new"
              autoComplete="new-password"
              type={showNew ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="输入不少于 8 位的新密码"
              required
              minLength={8}
              className="nt-input h-9 w-full pl-9 pr-10 py-1.5 text-xs"
            />
            <button
              type="button"
              aria-label={showNew ? '隐藏新密码' : '显示新密码'}
              aria-pressed={showNew}
              onClick={() => setShowNew(!showNew)}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-[var(--nt-subtle)] hover:text-[var(--nt-ink)] transition-colors"
            >
              {showNew ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>

        {/* Confirm Password */}
        <div>
          <label htmlFor="password-confirm" className="mb-1 block text-[13px] font-medium text-ink">
            确认新密码
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[var(--nt-subtle)]">
              <KeyRound size={14} />
            </div>
            <input
              id="password-confirm"
              autoComplete="new-password"
              type={showConfirm ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="再次输入新密码以确认"
              required
              minLength={8}
              className="nt-input h-9 w-full pl-9 pr-10 py-1.5 text-xs"
            />
            <button
              type="button"
              aria-label={showConfirm ? '隐藏确认新密码' : '显示确认新密码'}
              aria-pressed={showConfirm}
              onClick={() => setShowConfirm(!showConfirm)}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-[var(--nt-subtle)] hover:text-[var(--nt-ink)] transition-colors"
            >
              {showConfirm ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>

        {newPassword && (
          <ul aria-label="新密码检查" className="space-y-1.5 border-l-2 border-line pl-3 text-xs">
            {[
              [isLengthValid, '至少 8 个字符'],
              [isDifferentFromOld, '与当前密码不同'],
              [isMatchesConfirm, '两次输入一致'],
            ].map(([passed, label]) => (
              <li key={String(label)} className="flex items-center gap-2 text-ink-muted">
                {passed ? <CheckCircle2 size={14} className="text-status-ready" aria-hidden="true" />
                  : <ShieldCheck size={14} className="text-ink-muted" aria-hidden="true" />}
                <span>{passed ? '符合：' : '待满足：'}{label}</span>
              </li>
            ))}
          </ul>
        )}

        {/* Submit */}
        <div className="flex items-center justify-end pt-3 border-t border-[var(--nt-line)]">
          <Button
            type="submit"
            disabled={loading || !oldPassword || !isLengthValid || !isMatchesConfirm || !isDifferentFromOld}
          >
            {loading ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>正在更新密码...</span>
              </>
            ) : (
              <span>保存新密码</span>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
};
