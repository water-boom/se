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
        className="nt-popover w-full max-w-lg rounded-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--nt-line)] bg-[var(--nt-surface)]">
          <div className="flex items-center gap-2">
            <Users size={17} className="text-[var(--nt-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--nt-ink)]">工作空间成员与权限 (RBAC)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="nt-icon-btn p-1"
          >
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto max-h-[calc(85vh-120px)]">
          <MemberMatrix workspaceId={workspaceId} />
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-[var(--nt-line)] bg-[var(--nt-surface)] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-[var(--nt-ink)] hover:bg-[var(--nt-hover)] rounded-lg border border-[var(--nt-line)] transition-colors"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
