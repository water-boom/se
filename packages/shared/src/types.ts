/**
 * ==============================================================================
 * SyncNote 全局共享类型与 DTO 契约 (@syncnote/shared)
 * ==============================================================================
 */

// ------------------------------------------------------------------------------
// 1. 通用枚举 (Enums)
// ------------------------------------------------------------------------------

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
  DOC_CREATE = 'DOC_CREATE',
  DOC_TITLE_UPDATE = 'DOC_TITLE_UPDATE',
  DOC_MOVE = 'DOC_MOVE',
  DOC_LOCK = 'DOC_LOCK',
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
}

// ------------------------------------------------------------------------------
// 2. 通用响应信封与分页模型 (API Envelope & Pagination)
// ------------------------------------------------------------------------------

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

// ------------------------------------------------------------------------------
// 3. 认证模块 DTO (Auth)
// ------------------------------------------------------------------------------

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


// ------------------------------------------------------------------------------
// 4. 工作空间模块 DTO (Workspace)
// ------------------------------------------------------------------------------

export interface CreateWorkspaceDto {
  name: string;
  slug: string;
  icon?: string;
}

export interface UpdateWorkspaceDto {
  name?: string;
  icon?: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  icon: string | null;
  role: UserRole;
  createdAt: string;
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

// ------------------------------------------------------------------------------
// 5. 页面与目录树模块 DTO (Document & Tree)
// ------------------------------------------------------------------------------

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
  icon?: string | null;
  cover?: string | null;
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
  isDeleted: boolean;
  createdBy: string;
  effectivePermission: DocPermission;
  icon?: string | null;
  cover?: string | null;
  createdAt: string;
  updatedAt: string;
}

// ------------------------------------------------------------------------------
// 6. 排他锁模块 DTO (Document Lock)
// ------------------------------------------------------------------------------

export interface LockDocumentResponse {
  docId: string;
  isLocked: boolean;
  lockedBy: string;
  lockedAt: string;
  expiresInSeconds: number;
}

export interface LockHeartbeatResponse {
  success: boolean;
  expiresInSeconds: number;
}

// ------------------------------------------------------------------------------
// 7. 版本控制与审计模块 DTO (Version & Audit)
// ------------------------------------------------------------------------------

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
  targetVersion: number;
  diffChunks: Array<{
    type: 'add' | 'delete' | 'retain';
    value: string;
  }>;
}

export interface AuditLogDto {
  id: string;
  workspaceId: string;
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

// ------------------------------------------------------------------------------
// 8. 标签与收藏夹模块 DTO (Tags & Favorites)
// ------------------------------------------------------------------------------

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
  createdAt: string;
  updatedAt: string;
}

// ------------------------------------------------------------------------------
// 9. 评论批注模块 DTO (Comment)
// ------------------------------------------------------------------------------

export interface CreateCommentDto {
  content: string;
  parentId?: string | null;
  anchorMarkId?: string | null;
}

export interface CommentDto {
  id: string;
  docId: string;
  parentId: string | null;
  anchorMarkId: string | null;
  content: string;
  isResolved: boolean;
  authorId: string;
  authorName: string;
  authorAvatar: string | null;
  replies?: CommentDto[];
  createdAt: string;
  updatedAt: string;
}

// ------------------------------------------------------------------------------
// 10. 权限与受控外链模块 DTO (ACL & Share)
// ------------------------------------------------------------------------------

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
  expiresInDays?: number | null; // 1, 7, 30 或 null
}

export interface ShareItemDto {
  id: string;
  docId: string;
  shareToken: string;
  hasPassword: boolean;
  permission: SharePermission;
  allowExport: boolean;
  expiresAt: string | null;
  createdAt: string;
}

export interface PublicShareMetadata {
  shareToken: string;
  title: string;
  hasPassword: boolean;
  permission: SharePermission;
  allowExport: boolean;
  expiresAt: string | null;
}

export interface VerifySharePasswordDto {
  password?: string;
}

export interface ShareAuthResponse {
  shareAccessToken: string;
  expiresAt: string | null;
  permission: SharePermission;
  allowExport: boolean;
}

// ------------------------------------------------------------------------------
// 11. 存储与检索模块 DTO (Storage & Search)
// ------------------------------------------------------------------------------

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

export interface AttachmentDownloadResponse {
  downloadUrl: string;
  filename: string;
}

export interface SearchQueryDto {
  q: string;
  limit?: number;
}

export interface SearchResultItem {
  docId: string;
  title: string;
  highlightedTitle: string;
  highlightedContent: string;
  updatedAt: string;
}

// ------------------------------------------------------------------------------
// 12. WebSocket 控制信令报文定义 (WebSocket Custom Event Payloads)
// ------------------------------------------------------------------------------

export interface WsDocLockedEvent {
  type: 'DOC_LOCKED';
  docId: string;
  lockedBy: string;
  username: string;
}

export interface WsDocUnlockedEvent {
  type: 'DOC_UNLOCKED';
  docId: string;
}

export interface WsVersionRestoredEvent {
  type: 'VERSION_RESTORED_RESET';
  docId: string;
  newVersion: number;
}
