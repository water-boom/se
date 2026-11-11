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
  XCircle,
} from 'lucide-react';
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
        <h3 className="text-base font-semibold text-[#37352f]">安全凭证与密码</h3>
        <p className="text-xs text-[#37352f]/60 mt-1">
          定期更新密码有助于保障您的账户和文档资产安全。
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

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Old Password */}
        <div>
          <label className="block text-xs font-medium text-[#37352f] mb-1">
            当前旧密码
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#37352f]/40">
              <KeyRound size={14} />
            </div>
            <input
              type={showOld ? 'text' : 'password'}
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              placeholder="请输入当前正在使用的密码"
              required
              className="w-full pl-9 pr-10 py-1.5 text-xs border border-[#e9e7e4] rounded outline-none focus:border-[#2383e2] text-[#37352f] placeholder-[#37352f]/40 bg-white"
            />
            <button
              type="button"
              onClick={() => setShowOld(!showOld)}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#37352f]/40 hover:text-[#37352f] transition-colors"
            >
              {showOld ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>

        {/* New Password */}
        <div>
          <label className="block text-xs font-medium text-[#37352f] mb-1">
            新密码
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#37352f]/40">
              <KeyRound size={14} />
            </div>
            <input
              type={showNew ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="输入不少于 8 位的新密码"
              required
              minLength={8}
              className="w-full pl-9 pr-10 py-1.5 text-xs border border-[#e9e7e4] rounded outline-none focus:border-[#2383e2] text-[#37352f] placeholder-[#37352f]/40 bg-white"
            />
            <button
              type="button"
              onClick={() => setShowNew(!showNew)}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#37352f]/40 hover:text-[#37352f] transition-colors"
            >
              {showNew ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>

        {/* Confirm Password */}
        <div>
          <label className="block text-xs font-medium text-[#37352f] mb-1">
            确认新密码
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#37352f]/40">
              <KeyRound size={14} />
            </div>
            <input
              type={showConfirm ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="再次输入新密码以确认"
              required
              minLength={8}
              className="w-full pl-9 pr-10 py-1.5 text-xs border border-[#e9e7e4] rounded outline-none focus:border-[#2383e2] text-[#37352f] placeholder-[#37352f]/40 bg-white"
            />
            <button
              type="button"
              onClick={() => setShowConfirm(!showConfirm)}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-[#37352f]/40 hover:text-[#37352f] transition-colors"
            >
              {showConfirm ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>

        {/* Password Strength / Rules Feedback */}
        <div className="p-3 bg-[#f7f6f3] rounded border border-[#e9e7e4] space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#37352f]">
            <ShieldCheck size={14} className="text-[#2383e2]" />
            <span>密码安全规格检查：</span>
          </div>
          <div className="grid grid-cols-1 gap-1 text-xs text-[#37352f]/70">
            <div className="flex items-center gap-1.5">
              {isLengthValid ? (
                <CheckCircle2 size={13} className="text-emerald-600 flex-shrink-0" />
              ) : (
                <XCircle size={13} className="text-[#37352f]/30 flex-shrink-0" />
              )}
              <span className={isLengthValid ? 'text-emerald-700 font-medium' : ''}>
                密码长度达到 8 位以上
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {isDifferentFromOld ? (
                <CheckCircle2 size={13} className="text-emerald-600 flex-shrink-0" />
              ) : (
                <XCircle size={13} className="text-[#37352f]/30 flex-shrink-0" />
              )}
              <span className={isDifferentFromOld ? 'text-emerald-700 font-medium' : ''}>
                新密码与旧密码不同
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {isMatchesConfirm ? (
                <CheckCircle2 size={13} className="text-emerald-600 flex-shrink-0" />
              ) : (
                <XCircle size={13} className="text-[#37352f]/30 flex-shrink-0" />
              )}
              <span className={isMatchesConfirm ? 'text-emerald-700 font-medium' : ''}>
                两次输入密码完全一致
              </span>
            </div>
          </div>
        </div>

        {/* Submit */}
        <div className="flex items-center justify-end pt-3 border-t border-[#e9e7e4]">
          <button
            type="submit"
            disabled={loading || !oldPassword || !isLengthValid || !isMatchesConfirm || !isDifferentFromOld}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#2383e2] text-white text-xs font-medium rounded hover:bg-[#1a73e8] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {loading ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>正在更新密码...</span>
              </>
            ) : (
              <span>更新安全密码</span>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
