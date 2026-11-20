import { DocPermission } from "@syncnote/shared";
import { checkDocAccess, isSessionActive } from "./auth.js";

/** Bridges REST-side state changes into live collaboration rooms. */
export class CollaborationControl {
  constructor(
    private readonly redis: any,
    private readonly prisma: any,
  ) {}

  async isReadOnly(
    docId: string,
    userId: string | undefined,
    permission: DocPermission,
  ): Promise<boolean> {
    const holder = await this.redis.get(`lock:doc:${docId}`);
    return (
      permission === DocPermission.READ || Boolean(holder && holder !== userId)
    );
  }

  async refreshConnection(docId: string, connection: any): Promise<boolean> {
    const { sharePayload, sessionPayload, user } = connection.context;
    if (sessionPayload && !(await isSessionActive(sessionPayload))) {
      connection.close({ code: 4403, reason: "Session revoked or expired" });
      return false;
    }
    const permission = await checkDocAccess(
      docId,
      user?.id || sessionPayload?.sub,
      sharePayload,
    );
    if (permission === DocPermission.NONE) {
      connection.close({ code: 4403, reason: "Document access revoked" });
      return false;
    }
    const readOnly = await this.isReadOnly(docId, user?.id, permission);
    const changed =
      connection.context.permission !== permission ||
      connection.readOnly !== readOnly;
    connection.context.permission = permission;
    connection.readOnly = readOnly;
    if (changed)
      connection.sendStateless(
        JSON.stringify({ type: "DOCUMENT_ACCESS", permission, readOnly }),
      );
    return true;
  }

  async reconcile(instance: any): Promise<void> {
    for (const [docId, document] of instance.documents) {
      const holder = await this.redis.get(`lock:doc:${docId}`);
      if (!holder) {
        const healed = await this.prisma.document.updateMany({
          where: { id: docId, isLocked: true },
          data: { isLocked: false, lockedBy: null },
        });
        if (healed.count)
          document.broadcastStateless(
            JSON.stringify({ type: "DOC_UNLOCKED", docId }),
          );
      }
      for (const connection of document.getConnections())
        await this.refreshConnection(docId, connection);
    }
  }

  async handleEvent(
    instance: any,
    channel: string,
    payload: string,
  ): Promise<void> {
    const event = JSON.parse(payload);
    const document = instance.documents.get(event.docId);
    if (!document) return;
    if (channel === "channel:doc:reset") {
      // Never merge a restored snapshot into the previous CRDT history.
      document.broadcastStateless(
        JSON.stringify({ ...event, type: "VERSION_RESTORED_RESET" }),
      );
      instance.documents.delete(event.docId);
      for (const connection of document.getConnections())
        connection.close({
          code: 4409,
          reason: "Document restored; reload required",
        });
      return;
    }
    if (channel === "channel:doc:lock" || channel === "channel:doc:unlock") {
      document.broadcastStateless(
        JSON.stringify({
          ...event,
          type: channel.endsWith(":lock") ? "DOC_LOCKED" : "DOC_UNLOCKED",
        }),
      );
      for (const connection of document.getConnections())
        await this.refreshConnection(event.docId, connection);
    }
  }
}
