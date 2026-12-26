import { useEffect, useState } from 'react';
import { isAtLeastEdit, type UserProfile } from '@syncnote/shared';
import { apiClient, ApiRequestError } from '../../services/apiClient';
import { buildWorkspacePath } from '../../services/workspaceNavigation';

// Keep the account lookup separate from the share credential, even for the same document.
export function useShareAccount(docId?: string) {
  const [account, setAccount] = useState<UserProfile | null>(null);
  const [externalDoc, setExternalDoc] = useState<string>();
  const [member, setMember] = useState<{ docId: string; href: string; edit: boolean; userId: string }>();
  useEffect(() => {
    if (!apiClient.getToken()) return;
    let active = true;
    void apiClient
      .ensureAuth()
      .then(({ user }) => {
        if (active) setAccount(user);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    setMember(undefined);
    setExternalDoc(undefined);
    if (!account || !docId) return;
    let active = true;
    void apiClient
      .getDocument(docId)
      .then((detail) => {
        if (!active || detail.id !== docId || detail.isDeleted) return;
        const edit = !detail.isLocked && isAtLeastEdit(detail.effectivePermission);
        setMember({
          docId,
          userId: account.id,
          edit,
          href: buildWorkspacePath(detail.workspaceId, docId, edit ? 'edit=1' : ''),
        });
      })
      .catch((error) => {
        if (!active) return;
        if (!apiClient.getToken()) setAccount(null);
        else if (error instanceof ApiRequestError && [403, 404].includes(error.status)) setExternalDoc(docId);
      });
    return () => {
      active = false;
    };
  }, [account, docId]);
  return {
    external: Boolean(account && docId && externalDoc === docId),
    account,
    setAccount,
    member: member && member.docId === docId && member.userId === account?.id ? member : undefined,
  };
}
