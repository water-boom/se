import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  AuditAction,
  DocPermission,
  KnowledgeReviewQueryResponse,
  KnowledgeReviewResponse,
  KnowledgeReviewSummary,
  RecordKnowledgeReviewRequest,
  UserRole,
  isAtLeastEdit,
} from "@syncnote/shared";
import { lockDocumentsForUpdate } from "../../common";
import { PrismaService } from "../../prisma/prisma.service";
import {
  listAssignableMaintainerIds,
  loadReviewAccess,
  ReviewAccess,
  ReviewDocument,
  reviewDocumentScope,
  reviewDocumentSelect,
} from "./knowledge-review-access";
import {
  findReviewSnapshot,
  LatestKnowledgeReview,
  latestKnowledgeReviews,
} from "./knowledge-review-evidence";

const DEFAULT_VALIDITY_MS = 90 * 24 * 60 * 60 * 1_000;
const DOC_NOT_FOUND = "文档记录不存在或已被删除";
const SNAPSHOT_REQUIRED = "请先保存与当前内容一致的版本，再记录复审";
const SNAPSHOT_CHANGED =
  "选定的版本与当前已保存内容不一致，请刷新或重新保存版本后再复审";

function maintainerState(doc: ReviewDocument, access: ReviewAccess) {
  return access(doc, doc.knowledgeGovernance?.maintainerId);
}

function canAssign(
  doc: ReviewDocument,
  access: ReviewAccess,
  userId: string,
): boolean {
  const actor = access(doc, userId);
  return (
    isAtLeastEdit(actor.permission) &&
    (actor.member?.role === UserRole.OWNER ||
      actor.member?.role === UserRole.ADMIN)
  );
}

function canReview(
  doc: ReviewDocument,
  access: ReviewAccess,
  userId: string,
): boolean {
  return (
    doc.knowledgeGovernance?.maintainerId === userId &&
    isAtLeastEdit(access(doc, userId).permission)
  );
}

function computeSummary(
  doc: ReviewDocument,
  access: ReviewAccess,
  review: LatestKnowledgeReview | undefined,
  now: Date,
): KnowledgeReviewSummary {
  const maintainerId = doc.knowledgeGovernance?.maintainerId;
  const maintainer = maintainerState(doc, access);
  const eligible = isAtLeastEdit(maintainer.permission);
  const assignment = maintainerId ? { maintainerId } : {};
  if (!review) {
    if (maintainerId && !eligible) {
      return {
        ...assignment,
        status: "NEEDS_REVIEW",
        reason: "MAINTAINER_UNAVAILABLE",
      };
    }
    return { ...assignment, status: "UNVERIFIED" };
  }

  const brief = {
    ...assignment,
    reviewedAt: review.reviewedAt.toISOString(),
    expiresAt: review.expiresAt?.toISOString() ?? null,
  };
  if (
    !eligible ||
    review.assignmentRevision !== doc.knowledgeGovernance?.assignmentRevision ||
    review.reviewerMembershipId !== maintainer.member?.id
  ) {
    return {
      ...brief,
      status: "NEEDS_REVIEW",
      reason: "MAINTAINER_UNAVAILABLE",
    };
  }
  if (review.decision === "NEEDS_REVIEW")
    return { ...brief, status: "NEEDS_REVIEW" };
  if (review.expiresAt && review.expiresAt <= now) {
    return { ...brief, status: "NEEDS_REVIEW", reason: "EXPIRED" };
  }
  if (!review.contentMatches)
    return { ...brief, status: "NEEDS_REVIEW", reason: "CONTENT_CHANGED" };
  return { ...brief, status: "VERIFIED" };
}

function expiration(
  input: RecordKnowledgeReviewRequest,
  at: Date,
): Date | null {
  if (input.decision === "NEEDS_REVIEW") {
    if (input.expiresAt != null) {
      throw new BadRequestException("标记待复审时不能设置有效期");
    }
    return null;
  }
  if (input.expiresAt === null) return null;
  const expiresAt =
    input.expiresAt === undefined
      ? new Date(at.getTime() + DEFAULT_VALIDITY_MS)
      : new Date(input.expiresAt);
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= at) {
    throw new BadRequestException("复审有效期必须是未来时间");
  }
  return expiresAt;
}

@Injectable()
export class KnowledgeReviewService {
  constructor(private readonly prisma: PrismaService) {}

  async get(docId: string, userId: string): Promise<KnowledgeReviewResponse> {
    return this.read(async (tx) => {
      const { doc, access } = await this.loadOne(tx, docId, userId);
      return this.detail(tx, doc, access, userId);
    });
  }

  async query(
    docIds: string[],
    userId: string,
  ): Promise<KnowledgeReviewQueryResponse> {
    const ids = [...new Set(docIds)];
    return this.read(async (tx) => {
      const docs = await tx.document.findMany({
        where: { ...reviewDocumentScope(userId), id: { in: ids } },
        select: reviewDocumentSelect,
      });
      if (!docs.length) return { items: [] };
      const access = await loadReviewAccess(tx, docs, userId);
      const readable = new Map(
        docs
          .filter(
            (doc) => access(doc, userId).permission !== DocPermission.NONE,
          )
          .map((doc) => [doc.id, doc]),
      );
      const now = new Date();
      const evidence = await latestKnowledgeReviews(
        tx,
        [...readable.keys()],
        now,
      );

      return {
        items: ids.flatMap((docId) => {
          const doc = readable.get(docId);
          return doc
            ? [
                {
                  docId,
                  knowledgeReview: computeSummary(
                    doc,
                    access,
                    evidence.get(docId),
                    now,
                  ),
                },
              ]
            : [];
        }),
      };
    });
  }

  async assignMaintainer(
    docId: string,
    userId: string,
    maintainerId: string | null,
  ): Promise<KnowledgeReviewResponse> {
    return this.write(async (tx) => {
      await lockDocumentsForUpdate(tx, [docId]);
      const { doc, access } = await this.loadOne(
        tx,
        docId,
        userId,
        maintainerId ?? undefined,
      );
      if (!canAssign(doc, access, userId)) {
        throw new ForbiddenException(
          "只有具有该文档编辑权限的空间所有者或管理员才能分配维护人",
        );
      }
      if (
        maintainerId &&
        !isAtLeastEdit(access(doc, maintainerId).permission)
      ) {
        throw new BadRequestException(
          "维护人必须是该空间内具备本篇编辑权限的成员",
        );
      }

      const previousMaintainerId =
        doc.knowledgeGovernance?.maintainerId ?? null;
      if (previousMaintainerId !== maintainerId) {
        doc.knowledgeGovernance = await tx.documentKnowledgeGovernance.upsert({
          where: { docId },
          create: { docId, maintainerId },
          update: { maintainerId, assignmentRevision: { increment: 1 } },
          select: { maintainerId: true, assignmentRevision: true },
        });
        await tx.auditLog.create({
          data: {
            workspaceId: doc.workspaceId,
            docId,
            userId,
            action: AuditAction.KNOWLEDGE_MAINTAINER_CHANGE,
            details: {
              documentTitle: doc.title,
              previousMaintainerId,
              maintainerId,
            },
          },
        });
      }
      return this.detail(tx, doc, access, userId);
    });
  }

  async record(
    docId: string,
    userId: string,
    input: RecordKnowledgeReviewRequest,
  ): Promise<KnowledgeReviewResponse> {
    // Clients can omit snapshotId. Choose one exact candidate up front;
    // never silently switch to a different snapshot between the selection and the lock.
    const intended =
      input.snapshotId ??
      (await this.read(async (tx) => {
        const { doc, access } = await this.loadOne(tx, docId, userId);
        this.assertReviewer(doc, access, userId);
        const snapshot = await findReviewSnapshot(tx, docId);
        if (!snapshot) throw new ConflictException(SNAPSHOT_REQUIRED);
        return snapshot.id;
      }));

    return this.write(async (tx) => {
      // Same document row lock as collaborative persistence, rename and version creation.
      await lockDocumentsForUpdate(tx, [docId]);
      const { doc, access } = await this.loadOne(tx, docId, userId);
      const assignment = this.assertReviewer(doc, access, userId);
      const snapshot = await findReviewSnapshot(tx, docId, intended);
      if (!snapshot) throw new ConflictException(SNAPSHOT_CHANGED);

      const reviewedAt = new Date();
      const expiresAt = expiration(input, reviewedAt);
      const evidence = await tx.documentKnowledgeReview.create({
        data: {
          docId,
          snapshotId: snapshot.id,
          reviewerId: userId,
          reviewerMembershipId: assignment.memberId,
          assignmentRevision: assignment.revision,
          contentDigest: snapshot.contentDigest,
          decision: input.decision,
          note: input.note?.trim() || null,
          reviewedAt,
          expiresAt,
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: {
          workspaceId: doc.workspaceId,
          docId,
          userId,
          action: AuditAction.KNOWLEDGE_REVIEW_RECORD,
          details: {
            documentTitle: doc.title,
            knowledgeReviewId: evidence.id,
            snapshotId: snapshot.id,
            decision: input.decision,
            expiresAt: expiresAt?.toISOString() ?? null,
          },
        },
      });
      return this.detail(tx, doc, access, userId, snapshot.id);
    });
  }

  private assertReviewer(
    doc: ReviewDocument,
    access: ReviewAccess,
    userId: string,
  ) {
    const governance = doc.knowledgeGovernance;
    const actor = access(doc, userId);
    if (
      !governance ||
      governance.maintainerId !== userId ||
      !actor.member ||
      !isAtLeastEdit(actor.permission)
    ) {
      throw new ForbiddenException(
        "仅当前具备本篇编辑权限的文档维护人可以记录复审",
      );
    }
    return {
      memberId: actor.member.id,
      revision: governance.assignmentRevision,
    };
  }

  private async loadOne(
    tx: Prisma.TransactionClient,
    docId: string,
    userId: string,
    proposedMaintainerId?: string,
  ): Promise<{ doc: ReviewDocument; access: ReviewAccess }> {
    const doc = await tx.document.findFirst({
      where: { ...reviewDocumentScope(userId), id: docId },
      select: reviewDocumentSelect,
    });
    if (!doc) throw new NotFoundException(DOC_NOT_FOUND);
    const access = await loadReviewAccess(
      tx,
      [doc],
      userId,
      proposedMaintainerId,
    );
    if (access(doc, userId).permission === DocPermission.NONE) {
      throw new NotFoundException(DOC_NOT_FOUND);
    }
    return { doc, access };
  }

  private async detail(
    tx: Prisma.TransactionClient,
    doc: ReviewDocument,
    access: ReviewAccess,
    userId: string,
    matchedSnapshotId?: string,
  ): Promise<KnowledgeReviewResponse> {
    const now = new Date();
    const canAssignMaintainer = canAssign(doc, access, userId);
    const canRecordReview = canReview(doc, access, userId);
    const [review, reviewableSnapshotId, assignableMaintainerIds] =
      await Promise.all([
        latestKnowledgeReviews(tx, [doc.id], now).then((reviews) =>
          reviews.get(doc.id),
        ),
        canRecordReview
          ? (matchedSnapshotId ??
            findReviewSnapshot(tx, doc.id).then((s) => s?.id))
          : undefined,
        canAssignMaintainer
          ? listAssignableMaintainerIds(tx, doc)
          : undefined,
      ]);
    return {
      knowledgeReview: computeSummary(doc, access, review, now),
      canAssignMaintainer,
      canRecordReview,
      ...(reviewableSnapshotId ? { reviewableSnapshotId } : {}),
      ...(assignableMaintainerIds ? { assignableMaintainerIds } : {}),
    };
  }

  private read<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(fn, {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  }

  private async write<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    // Document + snapshot are locked/immutable. Serializable additionally gives the
    // membership and ancestor ACL reads a consistent ordering with other governance writes.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(fn, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          (error.code !== "P2034" &&
            !(
              error.code === "P2010" &&
              (error.meta?.code === "40001" || error.meta?.code === "40P01")
            ))
        ) {
          throw error;
        }
      }
    }
    throw new ConflictException("文档或复审状态正在变更，请刷新后重试");
  }
}
