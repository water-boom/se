import React from 'react';
import type { CollabUser } from '../hooks/useCollabConnection';
import { cn, formatAvatarInitials } from '../../../lib/utils';

export interface EditorSyncStatusProps {
  isConnected: boolean;
  isSynced: boolean;
  isSaving: boolean;
  saveFailed: boolean;
  hasProviderOrToken: boolean;
  activeUsers: CollabUser[];
}

export const EditorSyncStatus: React.FC<EditorSyncStatusProps> = ({
  isConnected,
  isSynced,
  isSaving,
  saveFailed,
  hasProviderOrToken,
  activeUsers,
}) => {
  const syncLabel = saveFailed
    ? '保存异常'
    : !hasProviderOrToken
      ? '本地文稿'
      : !isConnected
        ? '重新连接中'
        : !isSynced
          ? '同步中'
          : isSaving
            ? '保存中'
            : '已同步';

  return (
    <>
      {activeUsers.length > 0 && (
        <div className="noter-docbar-people" aria-label="当前在线协作者">
          {activeUsers.slice(0, 3).map((user, index) => (
            <span key={user.id || `${user.name}-${index}`} title={`${user.name} · 在线协同`}>
              {formatAvatarInitials(user.name, '协')}
            </span>
          ))}
          {activeUsers.length > 3 && (
            <span title={`另有 ${activeUsers.length - 3} 位协作者`}>+{activeUsers.length - 3}</span>
          )}
        </div>
      )}
      <div className="noter-docbar-sync" role="status" title={syncLabel}>
        <span
          aria-hidden="true"
          className={cn(
            'noter-docbar-led',
            saveFailed
              ? 'bg-status-wip'
              : isConnected && isSynced && !isSaving
                ? 'bg-status-ready'
                : 'bg-ink-subtle',
          )}
        />
        <span className="noter-docbar-sync-label">{syncLabel}</span>
      </div>
    </>
  );
};
