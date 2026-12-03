import { Prisma } from '@prisma/client';

/**
 * 在支持 $transaction 的 PrismaClient 上开启事务，同时兼容直接透传 plain mock 的单元测试。
 */
export async function runInTransaction<T>(
  prisma: any,
  fn: (tx: any) => Promise<T>,
): Promise<T> {
  if (typeof prisma?.$transaction === 'function') {
    return prisma.$transaction((tx: any) => fn(tx));
  }
  return fn(prisma);
}

/** 对工作空间行加 FOR UPDATE 悲观锁，用于串行化空间内序号分配与额度扣减等写操作。 */
export async function lockWorkspaceForUpdate(
  tx: any,
  workspaceId: string,
): Promise<void> {
  if (!workspaceId || typeof tx?.$queryRaw !== 'function') {
    return;
  }
  await tx.$queryRaw`SELECT id FROM workspace WHERE id = ${workspaceId} FOR UPDATE`;
}

/** 对指定文档行集合按稳定顺序加 FOR UPDATE 悲观锁，避免死锁并消除竞态。 */
export async function lockDocumentsForUpdate(
  tx: any,
  docIds: string[],
): Promise<void> {
  const uniqueIds = Array.from(new Set(docIds.filter(Boolean))).sort();
  if (uniqueIds.length === 0 || typeof tx?.$queryRaw !== 'function') {
    return;
  }
  await tx.$queryRaw`SELECT id FROM document WHERE id IN (${Prisma.join(uniqueIds)}) FOR UPDATE`;
}

/** 对附件记录行按稳定顺序加 FOR UPDATE 悲观锁。 */
export async function lockAttachmentsForUpdate(
  tx: any,
  attachmentIds: string[],
): Promise<void> {
  const uniqueIds = Array.from(new Set(attachmentIds.filter(Boolean))).sort();
  if (uniqueIds.length === 0 || typeof tx?.$queryRaw !== 'function') {
    return;
  }
  await tx.$queryRaw`SELECT id FROM attachment WHERE id IN (${Prisma.join(uniqueIds)}) FOR UPDATE`;
}
