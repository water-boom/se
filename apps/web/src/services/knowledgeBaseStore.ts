import {
  AclItemDto,
  AttachmentDto,
  AuditLogDto,
  CommentDto,
  DocPermission,
  DocumentVersionDetail,
  SharePermission,
  UpdateDocumentMetaDto,
  UserRole,
  WorkspaceAttachmentQueryDto,
  WorkspaceMemberDto,
  WorkspaceStorageStatsDto,
  WorkspaceSummary,
} from '@syncnote/shared';
import { apiClient } from './apiClient';
import type { WorkspaceLoadResult } from './workspaceNavigation';
import {
  createDoc,
  deleteDoc,
  findDoc,
  getAdjacentDocs,
  getAllDocs,
  getBreadcrumbTrail,
  getDocContentAst,
  getParentDoc,
  getTrash,
  getTree,
  loadTrash,
  moveDoc,
  purgeTrash,
  restoreTrash,
  searchTreeDocs,
  updateDocContent,
  updateDocMeta,
  updateDocTitle,
  applyRemoteDocMeta,
} from './store/documentDomain';
import {
  acquireLock,
  addComment,
  addReply,
  applyLockEvent,
  createShare,
  createVersion,
  deleteComment,
  getComments,
  getDocEffectivePermission,
  getDocumentAcls,
  getLockState,
  getShares,
  getVersions,
  loadComments,
  loadShares,
  loadVersionDetail,
  loadVersions,
  registerDocumentSaveBarrier,
  releaseLock,
  restoreVersion,
  revokeShare,
  setDocEffectivePermission,
  setDocumentAcls,
  toggleResolveComment,
  toggleRestricted,
} from './store/governanceDomain';
import type {
  BreadcrumbItem,
  DocShareItem,
  ExtendedDocNode,
  LockState,
  TagItem,
  TrashItem,
} from './store/models';
import {
  createStoreContext,
  notifyStore,
  prepareStoreUser,
  suspendStoreUser,
  type CreateDocOptions,
  type StoreContext,
} from './store/storeContext';
import {
  attachTag,
  createDocumentTag,
  createTag,
  deleteTag,
  detachTag,
  getFavorites,
  getTags,
  moveFavorite,
  removeWorkspaceTag,
  saveWorkspaceTag,
  toggleFavorite,
} from './store/taxonomyDomain';
import {
  createWorkspace,
  deleteAttachment,
  deleteWorkspace,
  getActiveWorkspace,
  getAuditLogs,
  getMembers,
  getStorageStats,
  getWorkspaceAttachments,
  getWorkspaces,
  hasLoadedActiveWorkspaceTree,
  hasLoadedWorkspaceList,
  initStore,
  inviteMember,
  refreshWorkspaceData,
  removeMember,
  setActiveWorkspace,
  setMembers,
  updateMemberRole,
  updateWorkspace,
} from './store/workspaceDomain';

export type { BreadcrumbItem, DocShareItem, ExtendedDocNode, LockState, TagItem, TrashItem } from './store/models';
export type { CreateDocOptions } from './store/storeContext';

export class KnowledgeBaseStore {
  private ctx: StoreContext;

  constructor() {
    this.ctx = createStoreContext({
      findDoc: (id) => this.findDoc(id),
      getAllDocs: () => this.getAllDocs(),
      refreshWorkspaceData: (wsId, seedIfEmpty) => this.refreshWorkspaceData(wsId, seedIfEmpty),
      setActiveWorkspace: (id, options) => this.setActiveWorkspace(id, options),
      createWorkspace: (name, slug) => this.createWorkspace(name, slug),
      updateDocTitle: (id, title) => this.updateDocTitle(id, title),
      updateDocContent: (id, contentMd, contentAst) => this.updateDocContent(id, contentMd, contentAst),
      releaseLock: (docId) => this.releaseLock(docId),
      createTag: (name, color) => this.createTag(name, color),
      attachTag: (docId, tagId) => this.attachTag(docId, tagId),
      search: (query) => this.search(query),
    });
  }

  /** @internal 保留单测直接读写内部状态字段的透传兼容 */
  get tree(): ExtendedDocNode[] { return this.ctx.tree; }
  set tree(v: ExtendedDocNode[]) { this.ctx.tree = v; }
  /** @internal */
  get workspaces(): WorkspaceSummary[] { return this.ctx.workspaces; }
  set workspaces(v: WorkspaceSummary[]) { this.ctx.workspaces = v; }
  /** @internal */
  get activeWorkspaceId(): string { return this.ctx.activeWorkspaceId; }
  set activeWorkspaceId(v: string) { this.ctx.activeWorkspaceId = v; }
  /** @internal */
  get comments(): Record<string, CommentDto[]> { return this.ctx.comments; }
  set comments(v: Record<string, CommentDto[]>) { this.ctx.comments = v; }
  /** @internal */
  get shares(): Record<string, DocShareItem[]> { return this.ctx.shares; }
  set shares(v: Record<string, DocShareItem[]>) { this.ctx.shares = v; }
  /** @internal */
  get trash(): TrashItem[] { return this.ctx.trash; }
  set trash(v: TrashItem[]) { this.ctx.trash = v; }
  /** @internal */
  get storageUserId(): string | null { return this.ctx.storageUserId; }
  set storageUserId(v: string | null) { this.ctx.storageUserId = v; }
  /** @internal */
  get isDemoMode(): boolean { return this.ctx.isDemoMode; }
  set isDemoMode(v: boolean) { this.ctx.isDemoMode = v; }
  /** @internal */
  get locks(): Record<string, LockState> { return this.ctx.locks; }
  set locks(v: Record<string, LockState>) { this.ctx.locks = v; }
  /** @internal */
  get favorites(): ExtendedDocNode[] { return this.ctx.favorites; }
  set favorites(v: ExtendedDocNode[]) { this.ctx.favorites = v; }
  /** @internal */
  get tags(): TagItem[] { return this.ctx.tags; }
  set tags(v: TagItem[]) { this.ctx.tags = v; }
  /** @internal */
  get members(): Record<string, WorkspaceMemberDto[]> { return this.ctx.members; }
  set members(v: Record<string, WorkspaceMemberDto[]>) { this.ctx.members = v; }
  /** @internal */
  get versions(): Record<string, DocumentVersionDetail[]> { return this.ctx.versions; }
  set versions(v: Record<string, DocumentVersionDetail[]>) { this.ctx.versions = v; }

  public prepareUser(userId: string): void { prepareStoreUser(this.ctx, userId); }
  public suspendUser(): void { suspendStoreUser(this.ctx); }
  public getLastError(): string | null { return this.ctx.lastError; }
  public clearError(): void {
    if (this.ctx.lastError !== null) {
      this.ctx.lastError = null;
      notifyStore(this.ctx);
    }
  }
  public getIsDemoMode(): boolean { return this.ctx.isDemoMode; }
  public isOnline(): boolean {
    if (this.ctx.isDemoMode || !apiClient.getToken()) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    return true;
  }
  public getVersion(): number { return this.ctx.version; }
  public subscribe(listener: () => void): () => void {
    this.ctx.listeners.add(listener);
    return () => this.ctx.listeners.delete(listener);
  }
  public getToken(): string { return this.ctx.isDemoMode ? '' : apiClient.getToken(); }

  public init(options: { loadActiveWorkspace?: boolean } = {}): Promise<void> { return initStore(this.ctx, options); }
  public refreshWorkspaceData(wsId: string, seedIfEmpty = true): Promise<WorkspaceLoadResult> { return refreshWorkspaceData(this.ctx, wsId, seedIfEmpty); }
  public getWorkspaces(): WorkspaceSummary[] { return getWorkspaces(this.ctx); }
  public hasLoadedWorkspaceList(): boolean { return hasLoadedWorkspaceList(this.ctx); }
  public hasLoadedActiveWorkspaceTree(): boolean { return hasLoadedActiveWorkspaceTree(this.ctx); }
  public getActiveWorkspace(): WorkspaceSummary | null { return getActiveWorkspace(this.ctx); }
  public setActiveWorkspace(id: string, options: { seedIfEmpty?: boolean; forceReload?: boolean } = {}): Promise<WorkspaceLoadResult> { return setActiveWorkspace(this.ctx, id, options); }
  public createWorkspace(name: string, slug: string): Promise<WorkspaceSummary> { return createWorkspace(this.ctx, name, slug); }
  public updateWorkspace(wsId: string, dto: { name?: string; icon?: string; storageQuotaBytes?: number }): Promise<WorkspaceSummary> { return updateWorkspace(this.ctx, wsId, dto); }
  public deleteWorkspace(wsId: string): Promise<boolean> { return deleteWorkspace(this.ctx, wsId); }
  public getAuditLogs(wsId?: string, query?: { docId?: string; action?: string; limit?: number; offset?: number }): Promise<AuditLogDto[]> { return getAuditLogs(this.ctx, wsId, query); }
  public getStorageStats(wsId?: string): Promise<WorkspaceStorageStatsDto> { return getStorageStats(this.ctx, wsId); }
  public getWorkspaceAttachments(wsId?: string, query?: WorkspaceAttachmentQueryDto): Promise<AttachmentDto[]> { return getWorkspaceAttachments(this.ctx, wsId, query); }
  public deleteAttachment(attId: string): Promise<boolean> { return deleteAttachment(attId); }
  public getMembers(wsId?: string): WorkspaceMemberDto[] { return getMembers(this.ctx, wsId); }
  public setMembers(wsId: string, members: WorkspaceMemberDto[]): void { setMembers(this.ctx, wsId, members); }
  public inviteMember(email: string, role: UserRole, wsId?: string): Promise<WorkspaceMemberDto> { return inviteMember(this.ctx, email, role, wsId); }
  public updateMemberRole(memberId: string, newRole: UserRole, wsId?: string): Promise<WorkspaceMemberDto> { return updateMemberRole(this.ctx, memberId, newRole, wsId); }
  public removeMember(memberId: string, wsId?: string): Promise<boolean> { return removeMember(this.ctx, memberId, wsId); }

  public getTree(): ExtendedDocNode[] { return getTree(this.ctx); }
  public getAllDocs(): ExtendedDocNode[] { return getAllDocs(this.ctx); }
  public findDoc(id: string): ExtendedDocNode | null { return findDoc(this.ctx, id); }
  public getParentDoc(docId: string): ExtendedDocNode | null { return getParentDoc(this.ctx, docId); }
  public getBreadcrumbTrail(docId: string): BreadcrumbItem[] { return getBreadcrumbTrail(this.ctx, docId); }
  public getAdjacentDocs(docId: string): { prev: ExtendedDocNode | null; next: ExtendedDocNode | null } { return getAdjacentDocs(this.ctx, docId); }
  public createDoc(arg1?: string | null, arg2?: string, isRestricted = false, optionsOrAst?: CreateDocOptions | Record<string, any>): Promise<ExtendedDocNode> { return createDoc(this.ctx, arg1, arg2, isRestricted, optionsOrAst); }
  public updateTitle(id: string, title: string): Promise<void> { return this.ctx.ops.updateDocTitle(id, title); }
  public updateDocTitle(id: string, title: string): Promise<void> { return updateDocTitle(this.ctx, id, title); }
  public applyRemoteDocMeta(id: string, meta: UpdateDocumentMetaDto & { title?: string }): void { applyRemoteDocMeta(this.ctx, id, meta); }
  public updateDocMeta(id: string, meta: UpdateDocumentMetaDto): void { updateDocMeta(this.ctx, id, meta); }
  public getDocContentAst(id: string): Record<string, any> | undefined { return getDocContentAst(this.ctx, id); }
  public updateDocContent(id: string, contentMd: string, contentAst?: Record<string, any>): void { updateDocContent(this.ctx, id, contentMd, contentAst); }
  public updateContentMd(id: string, contentMd: string): void { this.ctx.ops.updateDocContent(id, contentMd); }
  public moveDoc(docId: string, targetParentId: string | null, prevDocId?: string | null, nextDocId?: string | null): Promise<void> { return moveDoc(this.ctx, docId, targetParentId, prevDocId, nextDocId); }
  public deleteDoc(id: string): Promise<void> { return deleteDoc(this.ctx, id); }
  public getTrash(): TrashItem[] { return getTrash(this.ctx); }
  public loadTrash(wsId: string): Promise<TrashItem[]> { return loadTrash(this.ctx, wsId); }
  public restoreTrash(id: string): Promise<void> { return restoreTrash(this.ctx, id); }
  public purgeTrash(id?: string): Promise<void> { return purgeTrash(this.ctx, id); }
  public search(query: string): { doc: ExtendedDocNode; matchedSnippet: string }[] { return searchTreeDocs(this.ctx, query); }
  public searchDocs(query: string): ExtendedDocNode[] { return this.ctx.ops.search(query).map((r) => r.doc); }

  public setDocEffectivePermission(docId: string, permission: string | DocPermission): void { setDocEffectivePermission(this.ctx, docId, permission); }
  public getDocEffectivePermission(docId: string): DocPermission { return getDocEffectivePermission(this.ctx, docId); }
  public getDocumentAcls(docId: string): Promise<{ isRestricted: boolean; whitelist: AclItemDto[] }> { return getDocumentAcls(docId); }
  public setDocumentAcls(docId: string, isRestricted: boolean, whitelist: Array<{ userId: string; permission: 'READ' | 'EDIT' }>): Promise<{ isRestricted: boolean; whitelist: AclItemDto[] }> { return setDocumentAcls(this.ctx, docId, isRestricted, whitelist); }
  public toggleRestricted(id: string): Promise<void> { return toggleRestricted(this.ctx, id); }
  public applyLockEvent(docId: string, event: { type: string; lockedBy?: string; username?: string; lockedAt?: string; lockReason?: string | null; reviewAt?: string | null }): void { applyLockEvent(this.ctx, docId, event); }
  public getLockState(docId: string): LockState { return getLockState(this.ctx, docId); }
  public acquireLock(docId: string, _userId?: string, userName?: string, reason?: string, reviewAt?: string | null): Promise<void> { return acquireLock(this.ctx, docId, _userId, userName, reason, reviewAt); }
  public unlock(docId: string, _userId?: string): Promise<void> { return this.ctx.ops.releaseLock(docId); }
  public releaseLock(docId: string): Promise<void> { return releaseLock(this.ctx, docId); }
  public getVersions(docId: string): DocumentVersionDetail[] { return getVersions(this.ctx, docId); }
  public loadVersions(docId: string): Promise<DocumentVersionDetail[]> { return loadVersions(this.ctx, docId); }
  public loadVersionDetail(docId: string, versionId: string): Promise<DocumentVersionDetail> { return loadVersionDetail(this.ctx, docId, versionId); }
  public registerDocumentSaveBarrier(docId: string, waitForSave: () => Promise<void>): () => void { return registerDocumentSaveBarrier(this.ctx, docId, waitForSave); }
  public createVersion(docId: string, changeNote: string): Promise<DocumentVersionDetail> { return createVersion(this.ctx, docId, changeNote); }
  public restoreVersion(docId: string, versionId: string): Promise<{ newVersion: number }> { return restoreVersion(this.ctx, docId, versionId); }
  public getComments(docId: string): CommentDto[] { return getComments(this.ctx, docId); }
  public loadComments(docId: string, options?: { reportFailures?: boolean }): Promise<CommentDto[]> { return loadComments(this.ctx, docId, options); }
  public addComment(docId: string, content: string, anchorMarkId?: string | null): Promise<CommentDto> { return addComment(this.ctx, docId, content, anchorMarkId); }
  public addReply(docId: string, parentId: string, content: string): Promise<CommentDto> { return addReply(this.ctx, docId, parentId, content); }
  public toggleResolveComment(docId: string, commentId: string): Promise<void> { return toggleResolveComment(this.ctx, docId, commentId); }
  public deleteComment(docId: string, commentId: string): Promise<void> { return deleteComment(this.ctx, docId, commentId); }
  public getShares(docId: string): DocShareItem[] { return getShares(this.ctx, docId); }
  public loadShares(docId: string): Promise<DocShareItem[]> { return loadShares(this.ctx, docId); }
  public createShare(docId: string, permission: SharePermission, allowExportOrPassword?: boolean | string, passwordOrExpires?: string | number | null, expiresInDays?: number | null, disableCopy?: boolean, includeChildren?: boolean): Promise<DocShareItem> { return createShare(this.ctx, docId, permission, allowExportOrPassword, passwordOrExpires, expiresInDays, disableCopy, includeChildren); }
  public revokeShare(docIdOrShareId: string, shareId?: string): Promise<void> { return revokeShare(this.ctx, docIdOrShareId, shareId); }

  public getFavorites(): ExtendedDocNode[] { return getFavorites(this.ctx); }
  public toggleFavorite(docId: string): Promise<void> { return toggleFavorite(this.ctx, docId); }
  public moveFavorite(docId: string, targetId: string, after: boolean): Promise<void> { return moveFavorite(this.ctx, docId, targetId, after); }
  public saveWorkspaceTag(name: string, color: string, id?: string): Promise<void> { return saveWorkspaceTag(this.ctx, name, color, id); }
  public removeWorkspaceTag(id: string): Promise<void> { return removeWorkspaceTag(this.ctx, id); }
  public getTags(): TagItem[] { return getTags(this.ctx); }
  public createTag(name: string, color: string): TagItem { return createTag(this.ctx, name, color); }
  public createDocumentTag(docId: string, name: string, color: string): Promise<void> { return createDocumentTag(this.ctx, docId, name, color); }
  public deleteTag(id: string): void { deleteTag(this.ctx, id); }
  public attachTag(docId: string, tagId: string): void { attachTag(this.ctx, docId, tagId); }
  public detachTag(docId: string, tagId: string): void { detachTag(this.ctx, docId, tagId); }
}

export const kbStore = new KnowledgeBaseStore();
