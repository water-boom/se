import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocPermission } from '@syncnote/shared';
import { CollaborationControl } from '../src/control.js';
import {
  setCustomPermissionChecker,
  setCustomSessionChecker,
} from '../src/auth.js';

afterEach(() => {
  setCustomPermissionChecker(null);
  setCustomSessionChecker(null);
});

function setup() {
  let isLocked = false;
  const prisma = {
    document: {
      findUnique: vi.fn(async () => ({ isLocked, isDeleted: false })),
    },
  };
  const connection = {
    context: {
      user: { id: 'editor' },
      sessionPayload: { sub: 'editor' },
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
  const instance = { documents: new Map([['doc', document]]) };
  return {
    control: new CollaborationControl(() => prisma),
    instance,
    document,
    connection,
    prisma,
    setLocked: (val: boolean) => {
      isLocked = val;
    },
  };
}

describe('Live collaboration control (Freeze Lock & Event-driven revocation)', () => {
  it('freezes all active connections when DOC_LOCKED fires and restores write on DOC_UNLOCKED', async () => {
    const s = setup();
    s.setLocked(true);
    await s.control.handleEvent(
      s.instance,
      'channel:doc:lock',
      JSON.stringify({ docId: 'doc', lockedBy: 'owner' }),
    );
    expect(s.connection.readOnly).toBe(true);
    expect(s.document.broadcastStateless).toHaveBeenCalledWith(
      JSON.stringify({ docId: 'doc', lockedBy: 'owner', type: 'DOC_LOCKED' }),
    );

    s.setLocked(false);
    await s.control.handleEvent(
      s.instance,
      'channel:doc:unlock',
      JSON.stringify({ docId: 'doc' }),
    );
    expect(s.connection.readOnly).toBe(false);
    expect(s.document.broadcastStateless).toHaveBeenCalledWith(
      JSON.stringify({ docId: 'doc', type: 'DOC_UNLOCKED' }),
    );
  });

  it('rejects a message or removes connection immediately after ACL/member revocation', async () => {
    const s = setup();
    setCustomPermissionChecker(async () => DocPermission.NONE);
    await s.control.handleEvent(
      s.instance,
      'channel:ws:member_removed',
      JSON.stringify({ workspaceId: 'ws', userId: 'editor' }),
    );
    expect(s.connection.close).toHaveBeenCalledWith({
      code: 4403,
      reason: 'Document access revoked',
    });
  });

  it('evicts the old CRDT room before closing its clients on restore', async () => {
    const s = setup();
    await s.control.handleEvent(
      s.instance,
      'channel:doc:reset',
      JSON.stringify({ docId: 'doc', newVersion: 5 }),
    );
    expect(s.instance.documents.has('doc')).toBe(false);
    expect(s.connection.close).toHaveBeenCalledWith({
      code: 4409,
      reason: 'Document restored; reload required',
    });
    expect(s.document.broadcastStateless).toHaveBeenCalledWith(
      JSON.stringify({
        docId: 'doc',
        newVersion: 5,
        type: 'VERSION_RESTORED_RESET',
      }),
    );
  });
});
