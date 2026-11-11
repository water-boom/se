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
        className="w-full max-w-lg bg-white rounded shadow-[0_8px_24px_rgba(15,15,15,0.12)] border border-[#e9e7e4] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e9e7e4]">
          <div className="flex items-center gap-2">
            <Users size={17} className="text-[#37352f]" />
            <h2 className="text-sm font-semibold text-[#37352f]">工作空间成员与权限 (RBAC)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 hover:bg-[#efedea] rounded text-[#37352f]/60 hover:text-[#37352f] transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto max-h-[calc(85vh-120px)]">
          <MemberMatrix workspaceId={workspaceId} />
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-[#e9e7e4] bg-[#f7f6f3] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-[#37352f] hover:bg-[#efedea] rounded border border-[#e9e7e4] transition-colors"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
