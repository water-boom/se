import { NotFoundException } from '@nestjs/common';
import { PolicyShareContext } from '@syncnote/shared';
import { hasRestrictedBoundary } from './document-restriction';

export interface LiveShareResolution {
  shareId: string | null;
  shareRecord: any | null;
  shareContext: PolicyShareContext;
}

/**
 * Normalize a share token payload and re-validate against the live DocumentShare row
 * (when `documentShare.findUnique` is available) so revoked/expired/restricted/narrowed shares
 * are rejected consistently across REST endpoints.
 */
export async function resolveLiveShareContext(
  db: any,
  sharePayload: any,
): Promise<LiveShareResolution | null | undefined> {
  if (!sharePayload) {
    return undefined;
  }

  const rootDocId = sharePayload.rootDocId || sharePayload.docId;
  let shareContext: PolicyShareContext = {
    docId: sharePayload.docId,
    rootDocId,
    includeChildren: Boolean(sharePayload.includeChildren),
    workspaceId: sharePayload.workspaceId,
    permission: sharePayload.permission,
    shareToken: sharePayload.shareToken,
    allowExport: sharePayload.allowExport,
    expiresAt: sharePayload.expiresAt,
    exp: sharePayload.exp,
  };

  let shareRecord: any = null;
  if (
    sharePayload.shareToken &&
    typeof db?.documentShare?.findUnique === 'function'
  ) {
    shareRecord = await db.documentShare.findUnique({
      where: { shareToken: sharePayload.shareToken },
      include: {
        document: {
          select: {
            id: true,
            workspaceId: true,
            treePath: true,
            isRestricted: true,
            isDeleted: true,
          },
        },
      },
    });

    if (!shareRecord) {
      return null;
    }

    if ('document' in shareRecord) {
      if (
        !shareRecord.document ||
        shareRecord.document.isDeleted ||
        (await hasRestrictedBoundary(db, shareRecord.document))
      ) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }
    }
    if (shareRecord.docId && rootDocId && shareRecord.docId !== rootDocId) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (
      sharePayload.includeChildren === true &&
      shareRecord.includeChildren === false
    ) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    shareContext = {
      ...shareContext,
      docId: shareRecord.docId || shareContext.docId,
      rootDocId: shareRecord.docId || shareContext.rootDocId,
      includeChildren:
        shareRecord.includeChildren !== undefined
          ? Boolean(shareRecord.includeChildren)
          : shareContext.includeChildren,
      workspaceId:
        shareRecord.document?.workspaceId ?? shareContext.workspaceId,
      permission: shareRecord.permission ?? shareContext.permission,
      allowExport:
        shareRecord.allowExport !== undefined
          ? shareRecord.allowExport
          : shareContext.allowExport,
      expiresAt: shareRecord.expiresAt ?? shareContext.expiresAt,
    };
  }

  return {
    shareId: shareRecord?.id ?? sharePayload.shareId ?? null,
    shareRecord,
    shareContext,
  };
}
