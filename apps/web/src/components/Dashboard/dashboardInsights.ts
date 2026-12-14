import { AuditAction, type AuditLogDto } from '@syncnote/shared';
import type { ExtendedDocNode } from '../../services/knowledgeBaseStore';

export const STALE_DOC_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface KnowledgeHealthSummary {
  totalCount: number;
  lockedCount: number;
  authorityRatio: number;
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

export function isDocReviewDue(reviewAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!reviewAt) return false;
  const ts = new Date(reviewAt).getTime();
  if (Number.isNaN(ts)) return false;
  return ts <= nowMs;
}

export function isDocStale(updatedAt: string, staleDays = STALE_DOC_DAYS, nowMs = Date.now()): boolean {
  const ts = new Date(updatedAt).getTime();
  if (Number.isNaN(ts)) return false;
  return nowMs - ts > staleDays * DAY_MS;
}

/** 计算团队知识库权威定稿率、到期待复审、长期未更新与未分类标签页面指标。 */
export function computeKnowledgeHealth(
  allDocs: ExtendedDocNode[],
  staleDays = STALE_DOC_DAYS,
  nowMs = Date.now(),
): KnowledgeHealthSummary {
  const totalCount = allDocs.length;
  const lockedDocs = allDocs.filter((doc) => doc.isLocked);
  const lockedCount = lockedDocs.length;
  const authorityRatio = totalCount > 0 ? Math.round((lockedCount / totalCount) * 100) : 0;

  const reviewDueDocs = allDocs
    .filter((doc) => isDocReviewDue(doc.reviewAt, nowMs))
    .sort((a, b) => new Date(a.reviewAt || 0).getTime() - new Date(b.reviewAt || 0).getTime());

  const reviewDueIds = new Set(reviewDueDocs.map((doc) => doc.id));

  const staleDocs = allDocs
    .filter((doc) => !doc.isLocked && !reviewDueIds.has(doc.id) && isDocStale(doc.updatedAt, staleDays, nowMs))
    .sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime());

  const untaggedDocs = allDocs.filter((doc) => !doc.tags || doc.tags.length === 0);

  return {
    totalCount,
    lockedCount,
    authorityRatio,
    reviewDueDocs,
    staleDocs,
    untaggedDocs,
  };
}

const AUDIT_ACTION_VERBS: Record<string, string> = {
  [AuditAction.DOC_CREATE]: '创建了知识页',
  [AuditAction.DOC_TITLE_UPDATE]: '更新了页面标题',
  [AuditAction.DOC_META_UPDATE]: '更新了页面元信息',
  [AuditAction.DOC_MOVE]: '调整了目录结构',
  [AuditAction.DOC_LOCK]: '定稿锁定了',
  [AuditAction.DOC_UNLOCK]: '解除了定稿锁',
  [AuditAction.DOC_FORCE_UNLOCK]: '强制解锁了',
  [AuditAction.DOC_TRASH]: '移入回收站',
  [AuditAction.DOC_RESTORE]: '从回收站恢复了',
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
  [AuditAction.WORKSPACE_OWNER_TRANSFER]: '转移了空间所有权',
  [AuditAction.TEMPLATE_CREATE]: '创建了空间模板',
  [AuditAction.TEMPLATE_UPDATE]: '更新了空间模板',
  [AuditAction.TEMPLATE_DELETE]: '删除了空间模板',
};

/** 将服务端审计记录映射为门户侧栏可读的团队协作动态条目。 */
export function formatTeamActivityEntry(log: AuditLogDto): FormattedTeamActivity {
  const actorName = log.username || '团队成员';
  const verb = AUDIT_ACTION_VERBS[log.action] || '执行了协作操作';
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
