import { afterEach, describe, expect, it, vi } from "vitest";
import { DocPermission } from "@syncnote/shared";
import { CollaborationControl } from "../src/control.js";
import {
  setCustomPermissionChecker,
  setCustomSessionChecker,
} from "../src/auth.js";

afterEach(() => {
  setCustomPermissionChecker(null);
  setCustomSessionChecker(null);
});
function setup() {
  let holder: string | null = "owner";
  const redis = { get: vi.fn(async () => holder) };
  const prisma = {
    document: { updateMany: vi.fn(async () => ({ count: 1 })) },
  };
  const connection = {
    context: {
      user: { id: "editor" },
      sessionPayload: { sub: "editor" },
      permission: DocPermission.EDIT,
    },
    readOnly: false,
    sendStateless: vi.fn(),
    close: vi.fn(),
  };
  setCustomPermissionChecker(async () => DocPermission.EDIT);
  setCustomSessionChecker(async () => true);
  const document = {
    getConnections: () => [connection],
    broadcastStateless: vi.fn(),
  };
  const instance = { documents: new Map([["doc", document]]) };
  return {
    control: new CollaborationControl(redis, prisma),
    instance,
    document,
    connection,
    prisma,
    unlock: () => {
      holder = null;
    },
  };
}

describe("Live collaboration control", () => {
  it("enforces the lock on writers and heals the expired database flag", async () => {
    const s = setup();
    await s.control.handleEvent(
      s.instance,
      "channel:doc:lock",
      JSON.stringify({ docId: "doc", lockedBy: "owner" }),
    );
    expect(s.connection.readOnly).toBe(true);
    s.unlock();
    await s.control.reconcile(s.instance);
    expect(s.connection.readOnly).toBe(false);
    expect(s.prisma.document.updateMany).toHaveBeenCalled();
    expect(s.document.broadcastStateless).toHaveBeenCalledWith(
      JSON.stringify({ type: "DOC_UNLOCKED", docId: "doc" }),
    );
  });

  it("rejects a message immediately after membership or ACL revocation", async () => {
    const s = setup();
    setCustomPermissionChecker(async () => DocPermission.NONE);
    expect(await s.control.refreshConnection("doc", s.connection)).toBe(false);
    expect(s.connection.close).toHaveBeenCalledWith({
      code: 4403,
      reason: "Document access revoked",
    });
  });

  it("evicts the old CRDT room before closing its clients on restore", async () => {
    const s = setup();
    await s.control.handleEvent(
      s.instance,
      "channel:doc:reset",
      JSON.stringify({ docId: "doc", newVersion: 5 }),
    );
    expect(s.instance.documents.has("doc")).toBe(false);
    expect(s.connection.close).toHaveBeenCalledWith({
      code: 4409,
      reason: "Document restored; reload required",
    });
    expect(s.document.broadcastStateless).toHaveBeenCalledWith(
      JSON.stringify({
        docId: "doc",
        newVersion: 5,
        type: "VERSION_RESTORED_RESET",
      }),
    );
  });
});
