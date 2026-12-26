import { AuditAction, type AuditLogDto } from '@syncnote/shared';
import type { ExtendedDocNode } from '../../services/knowledgeBaseStore';
import type { KnowledgeReviewProjection } from '../../services/knowledgeReview';
import {
  resolveKnowledgeReviewStatus,
  type KnowledgeReviewDisplayStatus,
} from '../KnowledgeReview/knowledgeReviewStatus';

export { isDocReviewDue } from '../KnowledgeReview/knowledgeReviewStatus';

export const STALE_DOC_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface KnowledgeHealthSummary {
  totalCount: number;
  lockedCount: number;
  lockRatio: number;
  verifiedDocs: ExtendedDocNode[];
  reviewStatusByDocId: ReadonlyMap<string, KnowledgeReviewDisplayStatus>;
  reviewDueDocs: ExtendedDocNode[];
  staleDocs: ExtendedDocNode[];
  untaggedDocs: ExtendedDocNode[];
}

export interface FormattedTeamActivity {
  id: string;
  actorName: string;
  verb: string;
  targetTitle: string;
  docId: string | null;
  createdAt: string;
}

export function isDocStale(updatedAt: string, staleDays = STALE_DOC_DAYS, nowMs = Date.now()): boolean {
  const ts = new Date(updatedAt).getTime();
  if (Number.isNaN(ts)) return false;
  return nowMs - ts > staleDays * DAY_MS;
}

/** 统计可见页面；定稿锁与内容核验各自独立。 */
export function computeKnowledgeHealth(
  allDocs: ExtendedDocNode[],
  staleDays = STALE_DOC_DAYS,
  nowMs = Date.now(),
  reviews: ReadonlyMap<string, KnowledgeReviewProjection> = new Map(),
): KnowledgeHealthSummary {
  const totalCount = allDocs.length;
  const lockedCount = allDocs.filter((doc) => doc.isLocked).length;
  const lockRatio = totalCount > 0 ? Math.round((lockedCount / totalCount) * 100) : 0;
  const reviewStatusByDocId = new Map(allDocs.map((doc) => [
    doc.id, resolveKnowledgeReviewStatus(reviews.get(doc.id), doc.reviewAt, nowMs),
  ]));
  const reviewDueDocs = allDocs
    .filter((doc) => reviewStatusByDocId.get(doc.id) === 'NEEDS_REVIEW')
    .sort((a, b) => {
      const due = (doc: ExtendedDocNode) => Date.parse(reviews.get(doc.id)?.expiresAt || doc.reviewAt || '');
      return (due(a) || 0) - (due(b) || 0);
    });

  const verifiedDocs = allDocs
    .filter((doc) => reviewStatusByDocId.get(doc.id) === 'VERIFIED')
    .sort((a, b) => {
      const checked = (doc: ExtendedDocNode) => Date.parse(reviews.get(doc.id)?.reviewedAt || doc.updatedAt);
      return (checked(b) || 0) - (checked(a) || 0);
    });

  const staleDocs = allDocs
    .filter((doc) => !doc.isLocked && reviewStatusByDocId.get(doc.id) !== 'NEEDS_REVIEW' && isDocStale(doc.updatedAt, staleDays, nowMs))
    .sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime());

  return {
    totalCount,
    lockedCount,
    lockRatio,
    verifiedDocs,
    reviewStatusByDocId,
    reviewDueDocs,
    staleDocs,
    untaggedDocs: allDocs.filter((doc) => !doc.tags || doc.tags.length === 0),
  };
}

const AUDIT_ACTION_VERBS: Partial<Record<AuditAction, string>> = {
  [AuditAction.DOC_CREATE]: '创建了知识页',
  [AuditAction.DOC_TITLE_UPDATE]: '更新了页面标题',
  [AuditAction.DOC_META_UPDATE]: '更新了页面元信息',
  [AuditAction.DOC_MOVE]: '调整了目录结构',
  [AuditAction.DOC_LOCK]: '定稿锁定了',
  [AuditAction.DOC_UNLOCK]: '解除了定稿锁',
  [AuditAction.DOC_FORCE_UNLOCK]: '强制解锁了',
  [AuditAction.DOC_TRASH]: '移入回收站',
  [AuditAction.DOC_RESTORE]: '从回收站恢复了',
  [AuditAction.DOC_PURGE]: '永久删除了',
  [AuditAction.VERSION_CREATE]: '保存了版本快照',
  [AuditAction.VERSION_RESTORE]: '恢复了历史版本',
  [AuditAction.ACL_CHANGE]: '调整了页面权限',
  [AuditAction.SHARE_CREATE]: '签发了外链分享',
  [AuditAction.SHARE_REVOKE]: '撤销了外链分享',
  [AuditAction.ATTACHMENT_UPLOAD]: '上传了附件至',
  [AuditAction.ATTACHMENT_DELETE]: '清理了附件于',
  [AuditAction.MEMBER_ADD]: '邀请成员加入空间',
  [AuditAction.MEMBER_ROLE_UPDATE]: '调整了成员角色',
  [AuditAction.MEMBER_REMOVE]: '移出了空间成员',
  [AuditAction.WORKSPACE_CREATE]: '初始化了团队空间',
  [AuditAction.WORKSPACE_DELETE]: '删除了团队空间',
  [AuditAction.WORKSPACE_OWNER_TRANSFER]: '转移了空间所有权',
  [AuditAction.TRASH_EMPTY]: '清空了回收站',
  [AuditAction.TEMPLATE_CREATE]: '创建了空间模板',
  [AuditAction.TEMPLATE_UPDATE]: '更新了空间模板',
  [AuditAction.TEMPLATE_DELETE]: '删除了空间模板',
  [AuditAction.KNOWLEDGE_MAINTAINER_CHANGE]: '指派了知识维护人',
  [AuditAction.KNOWLEDGE_REVIEW_RECORD]: '记录了知识核验',
};

/** 将服务端审计记录映射为门户侧栏可读的团队协作动态条目。 */
export function formatTeamActivityEntry(log: AuditLogDto): FormattedTeamActivity {
  const actorName = log.username || '团队成员';
  const verb = AUDIT_ACTION_VERBS[log.action as AuditAction] || '执行了协作操作';
  const rawDetailsTitle =
    log.details && typeof log.details.documentTitle === 'string' ? log.details.documentTitle : '';
  const targetTitle = log.docTitle || rawDetailsTitle || '';
  return {
    id: log.id,
    actorName,
    verb,
    targetTitle,
    docId: log.docId ?? null,
    createdAt: log.createdAt,
  };
}
