import React from 'react';
import { RightDrawerTab, VersionDrawerFocus } from '../../stores/drawerStore';
import { CommentsDrawer } from '../Modals/CommentsDrawer';
import { VersionDrawer } from '../Modals/VersionDrawer';
import { DocAuditDrawer } from './DocAuditDrawer';
import { DocAttachmentsDrawer } from './DocAttachmentsDrawer';

export interface RightDrawerHostProps {
  activeDrawer: RightDrawerTab;
  versionFocus?: VersionDrawerFocus;
  docId: string;
  docTitle: string;
  canViewHistory: boolean;
  canEdit: boolean;
  isLocked: boolean;
  attachmentListRevision: number;
  onClose: () => void;
  onVersionRestored?: () => void;
}

export const RightDrawerHost: React.FC<RightDrawerHostProps> = ({
  activeDrawer,
  versionFocus,
  docId,
  docTitle,
  canViewHistory,
  canEdit,
  isLocked,
  attachmentListRevision,
  onClose,
  onVersionRestored,
}) => {
  if (!docId || !activeDrawer) return null;

  return (
    <>
      <CommentsDrawer
        isOpen={activeDrawer === 'comments'}
        docId={docId}
        docTitle={docTitle}
        onClose={onClose}
      />

      {canViewHistory && (
        <VersionDrawer
          isOpen={activeDrawer === 'versions'}
          docId={docId}
          docTitle={docTitle}
          initialVersionId={versionFocus?.versionId}
          initialShowDiff={versionFocus?.showDiff}
          onClose={onClose}
          onVersionRestored={onVersionRestored}
        />
      )}

      {canViewHistory && (
        <DocAuditDrawer
          isOpen={activeDrawer === 'audit'}
          docId={docId}
          docTitle={docTitle}
          onClose={onClose}
        />
      )}

      <DocAttachmentsDrawer
        isOpen={activeDrawer === 'attachments'}
        docId={docId}
        docTitle={docTitle}
        canEdit={canEdit}
        isLocked={isLocked}
        listRevision={attachmentListRevision}
        onClose={onClose}
      />
    </>
  );
};
