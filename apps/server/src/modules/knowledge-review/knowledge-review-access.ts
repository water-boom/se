import { Prisma } from "@prisma/client";
import {
  DocPermission,
  isAtLeastEdit,
  parseTreePathIds,
  resolveDocumentAccess,
} from "@syncnote/shared";

export const reviewDocumentSelect = {
  id: true,
  workspaceId: true,
  treePath: true,
  title: true,
  isDeleted: true,
  isRestricted: true,
  createdBy: true,
  knowledgeGovernance: {
    select: { maintainerId: true, assignmentRevision: true },
  },
} satisfies Prisma.DocumentSelect;

export type ReviewDocument = Prisma.DocumentGetPayload<{
  select: typeof reviewDocumentSelect;
}>;

/** Scope candidate documents to spaces the caller belongs to before loading ACLs. */
export function reviewDocumentScope(userId: string): Prisma.DocumentWhereInput {
  return {
    isDeleted: false,
    workspace: { members: { some: { userId } } },
  };
}

/**
 * Load the existing policy inputs in bounded batches, with the same shared resolver as
 * REST and Collab. Do not expand the set of visible documents based on maintainership.
 */
export async function loadReviewAccess(
  tx: Prisma.TransactionClient,
  docs: ReviewDocument[],
  actorId: string,
  proposedMaintainerId?: string,
) {
  const paths = docs.map(
    (doc) => [doc.id, parseTreePathIds(doc.treePath, doc.id)] as const,
  );
  const pathByDoc = new Map(paths);
  const pathIds = [...new Set(paths.flatMap(([, ids]) => ids))];
  const workspaceIds = [...new Set(docs.map((doc) => doc.workspaceId))];
  const membershipScopes = new Map<string, Set<string>>();
  const aclScopes = new Map<string, Set<string>>();

  for (const doc of docs) {
    const subjects = [
      actorId,
      doc.knowledgeGovernance?.maintainerId,
      proposedMaintainerId,
    ];
    for (const subject of subjects) {
      if (!subject) continue;
      const spaces = membershipScopes.get(subject) ?? new Set();
      const aclDocuments = aclScopes.get(subject) ?? new Set();
      spaces.add(doc.workspaceId);
      pathByDoc.get(doc.id)?.forEach((id) => aclDocuments.add(id));
      membershipScopes.set(subject, spaces);
      aclScopes.set(subject, aclDocuments);
    }
  }

  const [ancestors, members, acls] = await Promise.all([
    tx.document.findMany({
      where: {
        id: { in: pathIds },
        workspaceId: { in: workspaceIds },
        isRestricted: true,
      },
      select: {
        id: true,
        workspaceId: true,
        treePath: true,
        isDeleted: true,
        isRestricted: true,
        createdBy: true,
      },
    }),
    tx.workspaceMember.findMany({
      where: {
        OR: [...membershipScopes].map(([userId, spaces]) => ({
          userId,
          workspaceId: { in: [...spaces] },
        })),
      },
      select: { id: true, userId: true, workspaceId: true, role: true },
    }),
    tx.documentAcl.findMany({
      where: {
        OR: [...aclScopes].map(([userId, ids]) => ({
          userId,
          docId: { in: [...ids] },
        })),
      },
      select: { docId: true, userId: true, permission: true },
    }),
  ]);

  const key = (first: string, second: string) =>
    JSON.stringify([first, second]);
  const ancestorById = new Map(ancestors.map((doc) => [doc.id, doc]));
  const membershipByKey = new Map(
    members.map((m) => [key(m.workspaceId, m.userId), m]),
  );
  const aclByKey = new Map(acls.map((a) => [key(a.docId, a.userId), a]));
  const relevantAncestors = new Map(
    docs.map((doc) => [
      doc.id,
      (pathByDoc.get(doc.id) ?? [])
        .map((id) => ancestorById.get(id))
        .filter((ancestor) => ancestor?.workspaceId === doc.workspaceId),
    ]),
  );

  return (doc: ReviewDocument, userId: string | null | undefined) => {
    if (!userId) return { permission: DocPermission.NONE, member: undefined };
    const member = membershipByKey.get(key(doc.workspaceId, userId));
    if (!member) return { permission: DocPermission.NONE, member: undefined };
    const { permission } = resolveDocumentAccess({
      doc,
      userId,
      workspaceMember: member,
      ancestors: (relevantAncestors.get(doc.id) ?? []).flatMap((node) =>
        node ? [node] : [],
      ),
      aclEntries: (pathByDoc.get(doc.id) ?? []).flatMap((id) => {
        const acl = aclByKey.get(key(id, userId));
        return acl ? [acl] : [];
      }),
    });
    return { permission, member };
  };
}

export type ReviewAccess = Awaited<ReturnType<typeof loadReviewAccess>>;

/** Resolve all workspace members eligible to maintain this document (EDIT+ via shared policy). */
export async function listAssignableMaintainerIds(
  tx: Prisma.TransactionClient,
  doc: ReviewDocument,
): Promise<string[]> {
  const pathIds = parseTreePathIds(doc.treePath, doc.id);
  const [ancestors, members, acls] = await Promise.all([
    tx.document.findMany({
      where: {
        id: { in: pathIds },
        workspaceId: doc.workspaceId,
        isRestricted: true,
      },
      select: {
        id: true,
        workspaceId: true,
        treePath: true,
        isDeleted: true,
        isRestricted: true,
        createdBy: true,
      },
    }),
    tx.workspaceMember.findMany({
      where: { workspaceId: doc.workspaceId },
      select: { userId: true, role: true },
    }),
    tx.documentAcl.findMany({
      where: { docId: { in: pathIds } },
      select: { docId: true, userId: true, permission: true },
    }),
  ]);
  const aclsByUser = new Map<
    string,
    Array<{ docId: string; userId: string; permission: string }>
  >();
  for (const acl of acls) {
    const list = aclsByUser.get(acl.userId) ?? [];
    list.push(acl);
    aclsByUser.set(acl.userId, list);
  }
  return members
    .filter((member) => {
      const { permission } = resolveDocumentAccess({
        doc,
        userId: member.userId,
        workspaceMember: member,
        ancestors,
        aclEntries: aclsByUser.get(member.userId) ?? [],
      });
      return isAtLeastEdit(permission);
    })
    .map((member) => member.userId)
    .sort();
}
