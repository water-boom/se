import { DocPermission } from '@syncnote/shared';
import { checkDocAccess, isSessionActive } from './auth.js';

/** Bridges REST-side governance/permission events into live collaboration rooms. */
export class CollaborationControl {
  constructor(
    _redis: any,
    private readonly prisma: any,
  ) {}

  async isReadOnly(
    docId: string,
    _userId: string | undefined,
    permission: DocPermission,
  ): Promise<boolean> {
    if (permission === DocPermission.READ || permission === DocPermission.NONE) {
      return true;
    }
    const doc = await this.prisma.document?.findUnique?.({
      where: { id: docId },
      select: { isLocked: true, isDeleted: true },
    });
    return Boolean(doc?.isLocked || doc?.isDeleted);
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
    const readOnly = await this.isReadOnly(docId, user?.id, permission);
    const changed =
      connection.context.permission !== permission ||
      connection.readOnly !== readOnly;
    connection.context.permission = permission;
    connection.readOnly = readOnly;
    if (changed) {
      connection.sendStateless(
        JSON.stringify({ type: 'DOCUMENT_ACCESS', permission, readOnly }),
      );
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
      instance.documents.delete(event.docId);
      for (const connection of document.getConnections()) {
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
