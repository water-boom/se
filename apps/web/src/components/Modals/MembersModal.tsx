import React from 'react';
import { X, Users } from 'lucide-react';
import { MemberMatrix } from '../Settings/tabs/MemberMatrix';

export interface MembersModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId?: string;
}

export const MembersModal: React.FC<MembersModalProps> = ({
  isOpen,
  onClose,
  workspaceId,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded shadow-[0_8px_24px_rgba(15,15,15,0.12)] border border-[#dfe7e0] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#dfe7e0]">
          <div className="flex items-center gap-2">
            <Users size={17} className="text-[#263c35]" />
            <h2 className="text-sm font-semibold text-[#263c35]">工作空间成员与权限 (RBAC)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-[#e5eee7] rounded text-[#263c35]/60 hover:text-[#263c35] transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto max-h-[calc(85vh-120px)]">
          <MemberMatrix workspaceId={workspaceId} />
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-[#dfe7e0] bg-[#f2f5f0] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-[#263c35] hover:bg-[#e5eee7] rounded border border-[#dfe7e0] transition-colors"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
