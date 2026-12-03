import { DocPermission } from '@syncnote/shared';
import { checkDocAccess, isSessionActive } from './auth.js';

export interface AccessState {
  permission: DocPermission;
  readOnly: boolean;
  isLocked: boolean;
}

/** Bridges REST-side governance/permission events into live collaboration rooms. */
export class CollaborationControl {
  constructor(
    _redis: any,
    private readonly prisma: any,
  ) {}

  async getAccessState(
    docId: string,
    permission: DocPermission,
  ): Promise<AccessState> {
    if (permission === DocPermission.READ || permission === DocPermission.NONE) {
      return { permission, readOnly: true, isLocked: false };
    }
    const doc = await this.prisma.document?.findUnique?.({
      where: { id: docId },
      select: { isLocked: true, isDeleted: true },
    });
    const isLocked = Boolean(doc?.isLocked);
    return {
      permission,
      readOnly: Boolean(isLocked || doc?.isDeleted),
      isLocked,
    };
  }

  async isReadOnly(
    docId: string,
    _userId: string | undefined,
    permission: DocPermission,
  ): Promise<boolean> {
    const state = await this.getAccessState(docId, permission);
    return state.readOnly;
  }

  async refreshConnection(docId: string, connection: any): Promise<boolean> {
    const { sharePayload, sessionPayload, user } = connection.context;
    if (sessionPayload && !(await isSessionActive(sessionPayload))) {
      connection.close({ code: 4403, reason: 'Session revoked or expired' });
      return false;
    }
    const permission = await checkDocAccess(
      docId,
      user?.id || sessionPayload?.sub,
      sharePayload,
    );
    if (permission === DocPermission.NONE) {
      connection.close({ code: 4403, reason: 'Document access revoked' });
      return false;
    }
    const state = await this.getAccessState(docId, permission);
    const wasEditable = connection.readOnly === false;
    const changed =
      connection.context.permission !== permission ||
      connection.readOnly !== state.readOnly;
    connection.context.permission = permission;
    connection.readOnly = state.readOnly;
    if (changed) {
      connection.sendStateless(
        JSON.stringify({ type: 'DOCUMENT_ACCESS', permission, readOnly: state.readOnly }),
      );
      if (wasEditable && state.readOnly && state.isLocked) {
        connection.sendStateless(
          JSON.stringify({ type: 'DOCUMENT_LOCK_REJECTED', docId }),
        );
      }
    }
    return true;
  }

  async handleEvent(
    instance: any,
    channel: string,
    payload: string,
  ): Promise<void> {
    const event = JSON.parse(payload);

    if (channel === 'channel:ws:member_removed') {
      for (const [docId, document] of instance.documents) {
        for (const connection of document.getConnections()) {
          if (connection.context?.user?.id === event.userId) {
            await this.refreshConnection(docId, connection);
          }
        }
      }
      return;
    }

    if (channel === 'channel:doc:acl_changed') {
      const targetIds: string[] = Array.isArray(event.affectedDocIds)
        ? event.affectedDocIds
        : event.docId
          ? [event.docId]
          : [];
      for (const targetDocId of targetIds) {
        const doc = instance.documents.get(targetDocId);
        if (!doc) continue;
        for (const connection of doc.getConnections()) {
          await this.refreshConnection(targetDocId, connection);
        }
      }
      return;
    }

    const document = instance.documents.get(event.docId);
    if (!document) return;

    if (channel === 'channel:doc:reset') {
      document.broadcastStateless(
        JSON.stringify({ ...event, type: 'VERSION_RESTORED_RESET' }),
      );
      const connections = Array.from(document.getConnections());
      if (typeof instance.unloadDocument === 'function') {
        await instance.unloadDocument(document);
      } else {
        instance.documents.delete(event.docId);
        document.destroy?.();
      }
      for (const connection of connections as any[]) {
        connection.close({
          code: 4409,
          reason: 'Document restored; reload required',
        });
      }
      return;
    }

    if (channel === 'channel:doc:lock' || channel === 'channel:doc:unlock') {
      document.broadcastStateless(
        JSON.stringify({
          ...event,
          type: channel.endsWith(':lock') ? 'DOC_LOCKED' : 'DOC_UNLOCKED',
        }),
      );
      for (const connection of document.getConnections()) {
        await this.refreshConnection(event.docId, connection);
      }
    }
  }
}
