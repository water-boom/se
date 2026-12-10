import { Prisma } from '@prisma/client';
import { parseTreePathIds } from '@syncnote/shared';

export async function hasRestrictedBoundary(
  db: Pick<Prisma.TransactionClient, 'document'>,
  doc: { id: string; treePath?: string | null; isRestricted?: boolean },
): Promise<boolean> {
  if (doc.isRestricted) return true;
  const ancestors = parseTreePathIds(doc.treePath, doc.id).filter((id) => id !== doc.id);
  if (!ancestors.length || typeof db.document?.findMany !== 'function') return false;
  const restricted = await db.document.findMany({
    where: { id: { in: ancestors }, isRestricted: true },
    select: { id: true },
  });
  return restricted.length > 0;
}
