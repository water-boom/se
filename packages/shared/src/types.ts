/**
 * 跨前后端共享的基础枚举、数据模型接口与 DTO 契约。
 */
export enum UserRole {
  OWNER = 'OWNER',
  ADMIN = 'ADMIN',
  EDITOR = 'EDITOR',
  VIEWER = 'VIEWER',
}

export enum DocPermission {
  NONE = 'NONE',
  READ = 'READ',
  EDIT = 'EDIT',
  ADMIN = 'ADMIN',
  OWNER = 'OWNER',
}

export enum SharePermission {
  READ = 'READ',
  COMMENT = 'COMMENT',
}

export enum AuditAction {
  USER_REGISTER = 'USER_REGISTER',
  USER_LOGIN = 'USER_LOGIN',
  WORKSPACE_CREATE = 'WORKSPACE_CREATE',
  WORKSPACE_DELETE = 'WORKSPACE_DELETE',
  MEMBER_ADD = 'MEMBER_ADD',
  MEMBER_ROLE_UPDATE = 'MEMBER_ROLE_UPDATE',
  MEMBER_REMOVE = 'MEMBER_REMOVE',
  DOC_CREATE = 'DOC_CREATE',
  DOC_TITLE_UPDATE = 'DOC_TITLE_UPDATE',
  DOC_MOVE = 'DOC_MOVE',
  DOC_LOCK = 'DOC_LOCK',
  KNOWLEDGE_MAINTAINER_CHANGE = 'KNOWLEDGE_MAINTAINER_CHANGE',
  KNOWLEDGE_REVIEW_RECORD = 'KNOWLEDGE_REVIEW_RECORD',
  DOC_UNLOCK = 'DOC_UNLOCK',
  DOC_FORCE_UNLOCK = 'DOC_FORCE_UNLOCK',
  DOC_TRASH = 'DOC_TRASH',
  DOC_RESTORE = 'DOC_RESTORE',
  DOC_PURGE = 'DOC_PURGE',
  VERSION_CREATE = 'VERSION_CREATE',
  VERSION_RESTORE = 'VERSION_RESTORE',
  ACL_CHANGE = 'ACL_CHANGE',
  SHARE_CREATE = 'SHARE_CREATE',
  SHARE_REVOKE = 'SHARE_REVOKE',
  ATTACHMENT_UPLOAD = 'ATTACHMENT_UPLOAD',
  ATTACHMENT_DELETE = 'ATTACHMENT_DELETE',
  DOC_META_UPDATE = 'DOC_META_UPDATE',
  WORKSPACE_OWNER_TRANSFER = 'WORKSPACE_OWNER_TRANSFER',
  TRASH_EMPTY = 'TRASH_EMPTY',
  TEMPLATE_CREATE = 'TEMPLATE_CREATE',
  TEMPLATE_UPDATE = 'TEMPLATE_UPDATE',
  TEMPLATE_DELETE = 'TEMPLATE_DELETE',
}

export interface ApiResponse<T = any> {
  code: number;
  message: string;
  data: T;
  timestamp: number;
}

export interface PaginationQuery {
  page?: number;
  limit?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface RegisterDto {
  email: string;
  password: string;
  username: string;
}

export interface LoginDto {
  email: string;
  password: string;
}

export interface RefreshTokenDto {
  refreshToken: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface AuthResponseData {
  user: UserProfile;
  tokens: AuthTokens;
}

export interface UpdateProfileDto {
  username?: string;
  avatarUrl?: string | null;
}

export interface UpdatePasswordDto {
  oldPassword: string;
  newPassword: string;
}

export interface CreateWorkspaceDto {
  name: string;
  slug: string;
  icon?: string;
}

export interface UpdateWorkspaceDto {
  name?: string;
  icon?: string;
  storageQuotaBytes?: number;
}

export interface TransferWorkspaceOwnerDto {
  targetUserId: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  icon: string | null;
  storageQuotaBytes?: number;
  role: UserRole;
  createdAt: string;
}

export interface WorkspaceInvitation {
  id: string;
  role: UserRole.VIEWER | UserRole.EDITOR;
  expiresAt: string;
}

export interface InvitationPreview extends WorkspaceInvitation {
  workspaceName: string;
  workspaceId: string;
  alreadyMember: boolean;
}

export interface WorkspaceMemberDto {
  id: string;
  userId: string;
  username: string;
  email: string;
  avatarUrl: string | null;
  role: UserRole;
  joinedAt: string;
}

export interface AddMemberDto {
  email: string;
  role?: UserRole;
}

export interface UpdateMemberRoleDto {
  role: UserRole;
}

export interface DuplicateDocumentDto {
  includeChildren?: boolean;
  title?: string;
}

export interface CreateDocumentDto {
  isRestricted?: boolean;
  workspaceId: string;
  parentId?: string | null;
  title?: string;
  initialAst?: Record<string, any>;
  icon?: string | null;
  cover?: string | null;
}

export interface UpdateDocumentTitleDto {
  title: string;
}

export interface UpdateDocumentMetaDto {
  icon?: string | null;
  cover?: string | null;
  reviewAt?: string | null;
}

export interface MoveDocumentDto {
  targetParentId: string | null;
  prevRank?: string;
  nextRank?: string;
}

export interface DocumentTreeNode {
  id: string;
  parentId: string | null;
  workspaceId: string;
  title: string;
  treePath: string;
  rank: string;
  isRestricted: boolean;
  isLocked: boolean;
  lockedBy: string | null;
  lockedAt?: string | null;
  lockReason?: string | null;
  reviewAt?: string | null;
  icon?: string | null;
  cover?: string | null;
  createdBy?: string;
  tags?: TagDto[];
  children?: DocumentTreeNode[];
  createdAt: string;
  updatedAt: string;
}

export interface DocumentDetailResponse {
  /** Changes only when history is restored, invalidating stale local CRDT drafts. */
  collabRevision?: string;
  id: string;
  workspaceId: string;
  parentId: string | null;
  treePath: string;
  rank: string;
  title: string;
  contentAst: Record<string, any>;
  contentMd: string;
  currentVersion: number;
  isRestricted: boolean;
  isLocked: boolean;
  lockedBy: string | null;
  lockedByName?: string | null;
  lockedAt?: string | null;
  lockReason?: string | null;
  reviewAt?: string | null;
  isDeleted: boolean;
  createdBy: string;
  effectivePermission: DocPermission;
  icon?: string | null;
  cover?: string | null;
  tags?: TagDto[];
  createdAt: string;
  updatedAt: string;
}

export interface LockDocumentDto {
  reason?: string;
  reviewAt?: string | null;
}

export interface LockDocumentResponse {
  docId: string;
  isLocked: boolean;
  lockedBy: string;
  lockedByName?: string | null;
  lockedAt: string;
  lockReason?: string | null;
  reviewAt?: string | null;
}

export interface CreateVersionSnapshotDto {
  changeNote?: string;
}

export interface DocumentVersionSummary {
  id: string;
  docId: string;
  versionNum: number;
  title: string;
  changeNote: string | null;
  authorId: string;
  authorName: string;
  createdAt: string;
}

export interface DocumentVersionDetail extends DocumentVersionSummary {
  contentAst: Record<string, any>;
  contentMd: string;
}

export interface VersionDiffResult {
  baseVersion: number;
  targetVersion: number | 'current';
  diffChunks: Array<{
    type: 'add' | 'delete' | 'retain';
    value: string;
  }>;
}

export interface AuditLogDto {
  id: string;
  workspaceId: string | null;
  docId: string | null;
  docTitle?: string | null;
  userId: string | null;
  username: string | null;
  userAvatar?: string | null;
  action: string;
  details: Record<string, any> | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface CreateTagDto {
  name: string;
  color?: string;
}

export interface UpdateTagDto {
  name?: string;
  color?: string;
}

export interface TagDto {
  id: string;
  workspaceId: string;
  name: string;
  color: string;
  createdAt: string;
}

export interface AttachTagDto {
  tagId: string;
}

export interface ReorderFavoritesDto {
  favoriteId: string;
  prevRank?: string;
  nextRank?: string;
}

export interface FavoriteItemDto {
  id: string;
  docId: string;
  docTitle: string;
  rank: string;
  createdAt: string;
}

export interface TrashItemDto {
  id: string;
  workspaceId: string;
  parentId: string | null;
  treePath: string;
  rank: string;
  title: string;
  isDeleted: boolean;
  effectivePermission?: DocPermission;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCommentDto {
  shareAccessToken?: string;
  content: string;
  parentId?: string | null;
  anchorMarkId?: string | null;
  guestName?: string | null;
}

export interface CommentDto {
  id: string;
  docId: string;
  parentId: string | null;
  anchorMarkId: string | null;
  content: string;
  isResolved: boolean;
  authorId: string | null;
  authorName: string;
  authorAvatar: string | null;
  guestName?: string | null;
  isGuest?: boolean;
  replies?: CommentDto[];
  createdAt: string;
  updatedAt: string;
}

export interface SetAclDto {
  isRestricted: boolean;
  whitelist?: Array<{
    userId: string;
    permission: 'READ' | 'EDIT';
  }>;
}

export interface AclItemDto {
  userId: string;
  username: string;
  email: string;
  permission: 'READ' | 'EDIT';
}

export interface CreateShareDto {
  password?: string;
  permission?: SharePermission;
  allowExport?: boolean;
  disableCopy?: boolean;
  includeChildren?: boolean;
  expiresInDays?: number | null; // 1, 7, 30 或 null
}

export interface ShareItemDto {
  id: string;
  docId: string;
  shareToken: string;
  hasPassword: boolean;
  permission: SharePermission;
  allowExport: boolean;
  disableCopy?: boolean;
  includeChildren?: boolean;
  expiresAt: string | null;
  createdAt: string;
}

export interface PublicShareMetadata {
  shareToken: string;
  rootDocId?: string;
  title: string;
  hasPassword: boolean;
  permission: SharePermission;
  allowExport: boolean;
  disableCopy?: boolean;
  includeChildren?: boolean;
  expiresAt: string | null;
}

export interface VerifySharePasswordDto {
  password?: string;
}

export interface ShareAuthResponse {
  shareAccessToken: string;
  rootDocId?: string;
  expiresAt: string | null;
  permission: SharePermission;
  allowExport: boolean;
  disableCopy?: boolean;
  includeChildren?: boolean;
}

export interface PublicShareTreeNodeDto {
  id: string;
  parentId: string | null;
  title: string;
  icon?: string | null;
  rank: string;
  isLocked: boolean;
  updatedAt: string;
}

export interface PresignUploadDto {
  filename: string;
  fileSize: number;
  mimeType: string;
  fileSha256: string;
  docId?: string;
  workspaceId?: string;
}

export interface PresignUploadResponse {
  isHitDeduplication: boolean; // 是否秒传命中
  attachmentId: string;
  uploadUrl?: string; // 若未命中秒传，下发临时 S3 PUT 预签名地址
  fileKey: string;
}

export interface ConfirmUploadDto {
  attachmentId: string;
}

export interface AttachmentDto {
  id: string;
  filename: string;
  fileSize: number;
  mimeType: string;
  fileKey: string;
  docId: string | null;
  docTitle?: string | null;
  createdBy?: string;
  uploaderName?: string | null;
  createdAt: string;
}

export interface WorkspaceStorageStatsDto {
  totalBytes: number;
  totalFiles: number;
  quotaBytes: number;
  usedPercentage: number;
  topFiles: AttachmentDto[];
}

export type AttachmentCategory =
  | 'all'
  | 'document'
  | 'image'
  | 'spreadsheet'
  | 'archive'
  | 'other';

export type AttachmentScope = 'all' | 'shared' | 'document';

export interface WorkspaceAttachmentQueryDto {
  search?: string;
  category?: AttachmentCategory;
  scope?: AttachmentScope;
  uploaderId?: string;
  limit?: number;
  offset?: number;
}

export interface WorkspaceTemplateDto {
  id: string;
  workspaceId: string;
  title: string;
  description: string;
  category: string;
  icon: string | null;
  contentAst: Record<string, any>;
  createdBy: string;
  creatorName?: string | null;
  /** Original source page, included only when the requesting member can read it now. */
  sourceDocument?: { id: string; title: string };
  createdAt: string;
  updatedAt: string;
}

export interface CreateWorkspaceTemplateDto {
  title: string;
  description?: string;
  category?: string;
  icon?: string | null;
  contentAst?: Record<string, any>;
  sourceDocId?: string;
}

export interface UpdateWorkspaceTemplateDto {
  title?: string;
  description?: string;
  category?: string;
  icon?: string | null;
  contentAst?: Record<string, any>;
}

export interface AttachmentDownloadResponse {
  downloadUrl: string;
  filename: string;
}

export type SearchSortOrder = 'relevance' | 'updated_desc' | 'updated_asc';

export interface SearchQueryDto {
  q?: string;
  limit?: number;
  tagId?: string;
  isLocked?: boolean;
  createdBy?: string;
  updatedAfter?: string;
  updatedBefore?: string;
  sort?: SearchSortOrder;
}

export interface SearchResultItem {
  docId: string;
  workspaceId?: string;
  workspaceName?: string;
  title: string;
  highlightedTitle: string;
  highlightedContent: string;
  isLocked?: boolean;
  tagIds?: string[];
  createdBy?: string;
  treePath?: string;
  reviewAt?: string | null;
  updatedAt: string;
}

export interface WsDocLockedEvent {
  type: 'DOC_LOCKED';
  docId: string;
  lockedBy: string;
  username: string;
  lockedAt?: string;
  lockReason?: string | null;
}

export interface WsDocUnlockedEvent {
  type: 'DOC_UNLOCKED';
  docId: string;
}

export interface WsVersionRestoredEvent {
  type: 'VERSION_RESTORED_RESET';
  docId: string;
  newVersion: number;
  collabRevision?: string;
}

export enum AttachmentStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  REMOVED = 'REMOVED',
}
