import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { AuditAction, UserRole } from "@syncnote/shared";
import { KnowledgeReviewService } from "../../src/modules/knowledge-review/knowledge-review.service";
import { PrismaService } from "../../src/prisma/prisma.service";

const testUrl = process.env.KNOWLEDGE_REVIEW_TEST_DATABASE_URL;
// Intentionally never use DATABASE_URL here: these synthetic tests write fixtures
// and demonstrate deletion using a dedicated, migrated disposable database.
const describeWithDatabase = testUrl ? describe : describe.skip;
const body = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "可复审知识" }] },
  ],
};

describeWithDatabase("Knowledge review PostgreSQL integration", () => {
  let db: PrismaService;
  let service: KnowledgeReviewService;
  const workspaceIds: string[] = [];
  const userIds: string[] = [];

  beforeAll(async () => {
    db = new PrismaService({ datasources: { db: { url: testUrl! } } });
    await db.$connect();
    service = new KnowledgeReviewService(db);
  });

  afterAll(async () => {
    if (!db) return;
    try {
      await db.workspace.deleteMany({ where: { id: { in: workspaceIds } } });
      await db.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await db.$disconnect();
    }
  });

  async function user(role: string) {
    const id = randomUUID();
    userIds.push(id);
    return db.user.create({
      data: {
        id,
        email: `${id}@knowledge-review.invalid`,
        username: role,
        passwordHash: "fixture",
      },
    });
  }

  async function fixture() {
    const [owner, admin, editor, reader, outsider] = await Promise.all(
      ["owner", "admin", "editor", "reader", "outsider"].map(user),
    );
    const workspace = await db.workspace.create({
      data: {
        name: "知识复审测试空间",
        ownerId: owner.id,
        slug: `kr-${randomUUID()}`,
        members: {
          create: [
            { userId: owner.id, role: UserRole.OWNER },
            { userId: admin.id, role: UserRole.ADMIN },
            { userId: editor.id, role: UserRole.EDITOR },
            { userId: reader.id, role: UserRole.VIEWER },
          ],
        },
      },
    });
    workspaceIds.push(workspace.id);
    async function document(
      options: {
        isLocked?: boolean;
        parentId?: string;
        isRestricted?: boolean;
      } = {},
    ) {
      const id = randomUUID();
      const { parentId, ...rest } = options;
      return db.document.create({
        data: {
          id,
          workspaceId: workspace.id,
          createdBy: owner.id,
          treePath: parentId ? `/${parentId}/${id}` : `/${id}`,
          parentId,
          rank: "h00000",
          title: "入职流程",
          contentAst: body,
          contentMd: "可复审知识",
          reviewAt: new Date("2000-01-01T00:00:00Z"),
          ...rest,
        },
      });
    }
    const doc = await document();
    return { owner, admin, editor, reader, outsider, workspace, doc, document };
  }

  async function snapshot(
    docId: string,
    authorId: string,
    versionNum = 2,
    contentAst?: Prisma.InputJsonValue,
  ) {
    const doc = await db.document.findUniqueOrThrow({ where: { id: docId } });
    return db.documentVersion.create({
      data: {
        docId,
        authorId,
        versionNum,
        title: doc.title,
        contentMd: doc.contentMd,
        contentAst: contentAst ?? (doc.contentAst as Prisma.InputJsonValue),
      },
    });
  }

  test("old reviewAt and locks never imply verified; a real snapshot is required", async () => {
    const { doc, owner, editor, reader } = await fixture();
    await db.document.update({
      where: { id: doc.id },
      data: { isLocked: true },
    });
    expect(await service.get(doc.id, owner.id)).toEqual({
      knowledgeReview: { status: "UNVERIFIED" },
      canAssignMaintainer: true,
      canRecordReview: false,
      assignableMaintainerIds: expect.arrayContaining([owner.id, editor.id]),
    });
    expect(
      (await service.get(doc.id, owner.id)).assignableMaintainerIds,
    ).not.toContain(reader.id);
    await service.assignMaintainer(doc.id, owner.id, editor.id);
    await expect(
      service.record(doc.id, editor.id, { decision: "STILL_VALID" }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      await db.documentKnowledgeReview.count({ where: { docId: doc.id } }),
    ).toBe(0);
  });

  test("locked verified chapter binds the canonical snapshot and logs without editing the document", async () => {
    const { doc, owner, editor, reader } = await fixture();
    const saved = await snapshot(doc.id, owner.id, 2, {
      _syncnoteYjsState: [1, 2],
      meta: { icon: "legacy" },
      content: body.content,
      type: "doc",
    });
    const before = await db.document.update({
      where: { id: doc.id },
      data: { isLocked: true },
    });
    await service.assignMaintainer(doc.id, owner.id, editor.id);
    expect(await service.get(doc.id, editor.id)).toMatchObject({
      canRecordReview: true,
      reviewableSnapshotId: saved.id,
    });
    const response = await service.record(doc.id, editor.id, {
      decision: "STILL_VALID",
      note: "仅供内部追溯",
      snapshotId: saved.id,
    });
    const ledger = await db.documentKnowledgeReview.findFirstOrThrow({
      where: { docId: doc.id },
    });
    expect(ledger).toMatchObject({
      docId: doc.id,
      snapshotId: saved.id,
      reviewerId: editor.id,
      decision: "STILL_VALID",
      contentDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
      note: "仅供内部追溯",
    });
    expect(ledger.expiresAt!.getTime() - ledger.reviewedAt.getTime()).toBe(
      90 * 24 * 60 * 60 * 1000,
    );
    expect(response.knowledgeReview.status).toBe("VERIFIED");
    expect(await db.document.findUnique({ where: { id: doc.id } })).toEqual(
      before,
    );
    expect(
      await db.auditLog.count({
        where: { docId: doc.id, action: AuditAction.KNOWLEDGE_REVIEW_RECORD },
      }),
    ).toBe(1);
    expect(await service.get(doc.id, reader.id)).toEqual({
      knowledgeReview: response.knowledgeReview,
      canAssignMaintainer: false,
      canRecordReview: false,
    });
  });

  test("changed persisted AST invalidates the review even with identical Markdown; stale proof cannot be reused", async () => {
    const { doc, owner, editor } = await fixture();
    const old = await snapshot(doc.id, owner.id);
    await service.assignMaintainer(doc.id, owner.id, editor.id);
    await service.record(doc.id, editor.id, {
      decision: "STILL_VALID",
      expiresAt: null,
    });
    await db.document.update({
      where: { id: doc.id },
      data: {
        contentAst: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", marks: [{ type: "bold" }], text: "可复审知识" },
              ],
            },
          ],
        },
      },
    });
    expect(
      (await service.get(doc.id, editor.id)).knowledgeReview,
    ).toMatchObject({
      status: "NEEDS_REVIEW",
      reason: "CONTENT_CHANGED",
    });
    const latest = await snapshot(doc.id, owner.id, 3);
    await expect(
      service.record(doc.id, editor.id, {
        decision: "STILL_VALID",
        snapshotId: old.id,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      await db.documentKnowledgeReview.count({ where: { docId: doc.id } }),
    ).toBe(1);
    expect(
      (
        await service.record(doc.id, editor.id, {
          decision: "STILL_VALID",
          snapshotId: latest.id,
          expiresAt: null,
        })
      ).knowledgeReview,
    ).toMatchObject({ status: "VERIFIED", expiresAt: null });
  });

  test("only workspace owners/admins with document EDIT+ may assign, and only the eligible maintainer records", async () => {
    const { doc, owner, admin, editor, reader, outsider } = await fixture();
    await expect(
      service.assignMaintainer(doc.id, editor.id, editor.id),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.assignMaintainer(doc.id, owner.id, reader.id),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.assignMaintainer(doc.id, owner.id, outsider.id),
    ).rejects.toMatchObject({ status: 400 });
    await db.documentAcl.create({
      data: { docId: doc.id, userId: admin.id, permission: "READ" },
    });
    expect((await service.get(doc.id, admin.id)).canAssignMaintainer).toBe(
      false,
    );
    await expect(
      service.assignMaintainer(doc.id, admin.id, editor.id),
    ).rejects.toMatchObject({ status: 403 });
    await db.documentAcl.update({
      where: { docId_userId: { docId: doc.id, userId: admin.id } },
      data: { permission: "EDIT" },
    });
    expect((await service.get(doc.id, admin.id)).canAssignMaintainer).toBe(
      true,
    );
    await service.assignMaintainer(doc.id, admin.id, editor.id);
    await expect(
      service.record(doc.id, admin.id, { decision: "NEEDS_REVIEW" }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(service.get(doc.id, outsider.id)).rejects.toMatchObject({
      status: 404,
    });
  });

  test("batch returns only readable IDs once and respects restricted-ancestor ACLs and trash", async () => {
    const { doc, owner, reader, document } = await fixture();
    const boundary = await document({ isRestricted: true });
    const child = await document({ parentId: boundary.id });
    const deleted = await document();
    await db.document.update({
      where: { id: deleted.id },
      data: { isDeleted: true },
    });
    const ids = [child.id, doc.id, child.id, deleted.id, randomUUID()];
    expect(await service.query(ids, reader.id)).toEqual({
      items: [{ docId: doc.id, knowledgeReview: { status: "UNVERIFIED" } }],
    });
    expect(await service.query(ids, owner.id)).toEqual({
      items: [
        { docId: child.id, knowledgeReview: { status: "UNVERIFIED" } },
        { docId: doc.id, knowledgeReview: { status: "UNVERIFIED" } },
      ],
    });
    await db.documentAcl.create({
      data: { docId: boundary.id, userId: reader.id, permission: "READ" },
    });
    expect(
      (await service.query(ids, reader.id)).items.map((x) => x.docId),
    ).toEqual([child.id, doc.id]);
  });

  test("reassignment and a replaced workspace membership do not resurrect old verification", async () => {
    const { doc, owner, editor, workspace } = await fixture();
    await snapshot(doc.id, owner.id);
    await service.assignMaintainer(doc.id, owner.id, editor.id);
    await service.record(doc.id, editor.id, { decision: "STILL_VALID" });
    await service.assignMaintainer(doc.id, owner.id, owner.id);
    await service.assignMaintainer(doc.id, owner.id, editor.id);
    expect((await service.get(doc.id, owner.id)).knowledgeReview).toMatchObject(
      {
        status: "NEEDS_REVIEW",
        reason: "MAINTAINER_UNAVAILABLE",
      },
    );
    await service.record(doc.id, editor.id, { decision: "STILL_VALID" });

    const key = { workspaceId: workspace.id, userId: editor.id };
    await db.workspaceMember.delete({ where: { workspaceId_userId: key } });
    expect((await service.get(doc.id, owner.id)).knowledgeReview.reason).toBe(
      "MAINTAINER_UNAVAILABLE",
    );
    await db.workspaceMember.create({ data: { ...key, role: "EDITOR" } });
    expect((await service.get(doc.id, owner.id)).knowledgeReview.reason).toBe(
      "MAINTAINER_UNAVAILABLE",
    );
    await service.record(doc.id, editor.id, { decision: "STILL_VALID" });
    expect((await service.get(doc.id, owner.id)).knowledgeReview.status).toBe(
      "VERIFIED",
    );
  });

  test("expired and explicit needs-review decisions appear independently of a lock", async () => {
    const { doc, owner, editor } = await fixture();
    await snapshot(doc.id, owner.id);
    await service.assignMaintainer(doc.id, owner.id, editor.id);
    await service.record(doc.id, editor.id, {
      decision: "STILL_VALID",
      expiresAt: null,
    });
    const latest = await db.documentKnowledgeReview.findFirstOrThrow({
      where: { docId: doc.id },
    });
    // Seed an already-expired historical record as a synthetic fixture; do not edit the existing record.
    await db.documentKnowledgeReview.create({
      data: {
        docId: latest.docId,
        snapshotId: latest.snapshotId,
        reviewerId: latest.reviewerId,
        reviewerMembershipId: latest.reviewerMembershipId,
        contentDigest: latest.contentDigest,
        assignmentRevision: latest.assignmentRevision,
        reviewedAt: new Date("2020-01-01T00:00:00Z"),
        expiresAt: new Date("2020-04-01T00:00:00Z"),
        decision: "STILL_VALID",
      },
    });
    expect((await service.get(doc.id, owner.id)).knowledgeReview).toMatchObject(
      {
        status: "NEEDS_REVIEW",
        reason: "EXPIRED",
      },
    );
    const result = await service.record(doc.id, editor.id, {
      decision: "NEEDS_REVIEW",
      note: "流程已过时",
    });
    expect(result.knowledgeReview).toMatchObject({
      status: "NEEDS_REVIEW",
      expiresAt: null,
    });
    expect(result.knowledgeReview.reason).toBeUndefined();
    expect(
      await db.documentKnowledgeReview.count({ where: { docId: doc.id } }),
    ).toBe(3);
  });

  test("deletion of a synthetic assignee or chapter does not leave active verification or block purge", async () => {
    const { doc, owner, editor } = await fixture();
    await snapshot(doc.id, owner.id);
    await service.assignMaintainer(doc.id, owner.id, editor.id);
    await service.record(doc.id, editor.id, { decision: "STILL_VALID" });
    await db.user.delete({ where: { id: editor.id } });
    expect((await service.get(doc.id, owner.id)).knowledgeReview).toMatchObject(
      {
        status: "NEEDS_REVIEW",
        reason: "MAINTAINER_UNAVAILABLE",
      },
    );
    await db.document.update({
      where: { id: doc.id },
      data: { isDeleted: true },
    });
    expect(
      await db.documentKnowledgeReview.count({ where: { docId: doc.id } }),
    ).toBe(1);
    await expect(service.get(doc.id, owner.id)).rejects.toMatchObject({
      status: 404,
    });
    await db.document.delete({ where: { id: doc.id } });
    expect(
      await db.documentKnowledgeReview.count({ where: { docId: doc.id } }),
    ).toBe(0);
    expect(
      await db.auditLog.count({
        where: {
          action: AuditAction.KNOWLEDGE_REVIEW_RECORD,
          workspaceId: doc.workspaceId,
          docId: null,
        },
      }),
    ).toBe(1);
  });
});
