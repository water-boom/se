import {
  UserRole,
  SharePermission,
  DocumentTreeNode,
  WorkspaceSummary,
  WorkspaceMemberDto,
  CommentDto,
  DocumentVersionDetail,
  AuditLogDto,
  WorkspaceStorageStatsDto,
  AttachmentDto,
} from '@syncnote/shared';
import { apiClient } from './apiClient';

export interface ExtendedDocNode extends Omit<DocumentTreeNode, 'children'> {
  contentMd?: string;
  tags?: string[];
  isFavorite?: boolean;
  children?: ExtendedDocNode[];
}

export interface BreadcrumbItem {
  id: string;
  title: string;
  icon?: string | null;
  isCurrent: boolean;
}

export interface TrashItem {
  id: string;
  workspaceId: string;
  title: string;
  parentId: string | null;
  treePath: string;
  deletedAt: string;
}

export interface DocShareItem {
  id: string;
  docId: string;
  shareToken: string;
  permission: SharePermission;
  allowExport: boolean;
  hasPassword: boolean;
  password?: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface LockState {
  docId: string;
  isLocked: boolean;
  lockedBy: string | null;
  lockedByName: string | null;
  expiresAt: number | null;
}

export interface TagItem {
  id: string;
  name: string;
  color: string;
}

const STORAGE_KEY = 'syncnote_local_cache_v2';

const defaultTags: TagItem[] = [
  { id: 'tag-arch', name: '系统架构', color: '#2563eb' },
  { id: 'tag-spec', name: '需求规范', color: '#059669' },
  { id: 'tag-crdt', name: 'CRDT算法', color: '#7c3aed' },
  { id: 'tag-core', name: '核心技术', color: '#ea580c' },
];

class KnowledgeBaseStore {
  private tree: ExtendedDocNode[] = [];
  private workspaces: WorkspaceSummary[] = [];
  private activeWorkspaceId: string = '';
  private favorites: ExtendedDocNode[] = [];
  private trash: TrashItem[] = [];
  private tags: TagItem[] = defaultTags;
  private members: Record<string, WorkspaceMemberDto[]> = {};
  private comments: Record<string, CommentDto[]> = {};
  private versions: Record<string, DocumentVersionDetail[]> = {};
  private shares: Record<string, DocShareItem[]> = {};
  private locks: Record<string, LockState> = {};
  private listeners: Set<() => void> = new Set();

  constructor() {
    this.loadFromStorage();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.saveToStorage();
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch (e) {
        console.error('Listener notification error:', e);
      }
    });
  }

  private loadFromStorage() {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      if (data) {
        const parsed = JSON.parse(data);
        if (parsed.tree) this.tree = parsed.tree;
        if (parsed.workspaces) this.workspaces = parsed.workspaces;
        if (parsed.activeWorkspaceId) this.activeWorkspaceId = parsed.activeWorkspaceId;
        if (parsed.favorites) this.favorites = parsed.favorites;
        if (parsed.trash) this.trash = parsed.trash;
        if (parsed.tags) this.tags = parsed.tags;
        if (parsed.members) this.members = parsed.members;
        if (parsed.comments) this.comments = parsed.comments;
        if (parsed.versions) this.versions = parsed.versions;
        if (parsed.shares) this.shares = parsed.shares;
        if (parsed.locks) this.locks = parsed.locks;
      }
    } catch {
      // ignore
    }
  }

  private saveToStorage() {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          tree: this.tree,
          workspaces: this.workspaces,
          activeWorkspaceId: this.activeWorkspaceId,
          favorites: this.favorites,
          trash: this.trash,
          tags: this.tags,
          members: this.members,
          comments: this.comments,
          versions: this.versions,
          shares: this.shares,
          locks: this.locks,
        }),
      );
    } catch {
      // ignore
    }
  }

  public getToken(): string {
    return apiClient.getToken();
  }

  public async init(): Promise<void> {
    try {
      // 1. Ensure authentication with real backend
      await apiClient.ensureAuth();

      // 2. Fetch or create workspaces
      let wsList = await apiClient.listWorkspaces();
      if (!wsList || wsList.length === 0) {
        const defaultWs = await apiClient.createWorkspace(
          'SyncNote 核心研发团队',
          `syncnote-core-${Date.now().toString(36)}`,
        );
        wsList = [defaultWs];
      }
      this.workspaces = wsList;

      if (!this.activeWorkspaceId || !wsList.find((w) => w.id === this.activeWorkspaceId)) {
        this.activeWorkspaceId = wsList[0].id;
      }

      await this.refreshWorkspaceData(this.activeWorkspaceId);
      this.notify();
    } catch (err) {
      console.warn('Backend sync failed, running in local fallback mode:', err);
      if (this.workspaces.length === 0) {
        this.workspaces = [
          {
            id: 'ws-default',
            name: 'SyncNote 团队工作空间',
            slug: 'workspace-default',
            ownerId: 'user-current',
            icon: '🏢',
            role: UserRole.OWNER,
            createdAt: new Date().toISOString(),
          },
        ];
        this.activeWorkspaceId = 'ws-default';
      }
      if (this.tree.length === 0) {
        this.tree = [
          {
            id: 'doc-welcome',
            workspaceId: this.activeWorkspaceId,
            title: '欢迎使用 SyncNote 团队知识库 (Notion 风格)',
            icon: '👋',
            cover: null,
            parentId: null,
            rank: '0|hzzzzz:',
            treePath: 'doc-welcome',
            isRestricted: false,
            isLocked: false,
            lockedBy: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            contentMd: '# 欢迎来到 SyncNote\n\n这是一个采用 **Notion 极简纸面美学** 的协同知识库系统。\n\n- ✏️ 实时多人富文本协同与光标感知\n- 📁 无限层级文档目录树与 LexoRank 排序\n- 🔒 细粒度权限管控与独占编辑锁\n- 🗃️ 历史版本快照与一键回滚',
            tags: ['tag-arch', 'tag-spec'],
            isFavorite: true,
            children: [
              {
                id: 'doc-guide',
                workspaceId: this.activeWorkspaceId,
                title: '快速上手指南与快捷键',
                icon: '🚀',
                cover: null,
                parentId: 'doc-welcome',
                rank: '0|i00000:',
                treePath: 'doc-welcome.doc-guide',
                isRestricted: false,
                isLocked: false,
                lockedBy: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                contentMd: '## 快捷键指南\n\n- 输入 `/` 唤出斜杠快捷指令菜单\n- 按 `Ctrl+K` 全局搜索文档\n- 支持 Markdown 语法即时渲染',
                tags: ['tag-core'],
                isFavorite: false,
                children: [],
              },
              {
                id: 'doc-arch',
                workspaceId: this.activeWorkspaceId,
                title: '系统架构设计规格',
                icon: '📐',
                cover: null,
                parentId: 'doc-welcome',
                rank: '0|i00001:',
                treePath: 'doc-welcome.doc-arch',
                isRestricted: false,
                isLocked: false,
                lockedBy: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                contentMd: '## 架构核心组件\n\n1. Web 端：React 18 + Tiptap + TailwindCSS\n2. 服务端：NestJS + Prisma + PostgreSQL\n3. 实时协同：Hocuspocus + Yjs + Redis',
                tags: ['tag-arch', 'tag-crdt'],
                isFavorite: true,
                children: [],
              },
            ],
          },
        ];
      }
      this.notify();
    }
  }

  public async refreshWorkspaceData(wsId: string): Promise<void> {
    try {
      // 1. Load tree
      let rawTree = await apiClient.getTree(wsId);
      if (!rawTree || rawTree.length === 0) {
        // Create initial welcome documents
        const welcomeDoc = await apiClient.createDocument({
          workspaceId: wsId,
          title: '欢迎使用 SyncNote 团队知识库',
        });
        await apiClient.createDocument({
          workspaceId: wsId,
          parentId: welcomeDoc.id,
          title: '快速上手与操作指南',
        });
        rawTree = await apiClient.getTree(wsId);
      }
      this.tree = (rawTree as ExtendedDocNode[]) || [];
      const initLocks = (nodes: ExtendedDocNode[]) => {
        for (const n of nodes) {
          if (n.isLocked) {
            this.locks[n.id] = {
              docId: n.id,
              isLocked: true,
              lockedBy: n.lockedBy,
              lockedByName: '其他成员',
              expiresAt: Date.now() + 60000,
            };
          }
          if (n.children && n.children.length > 0) {
            initLocks(n.children as ExtendedDocNode[]);
          }
        }
      };
      initLocks(this.tree);

      // 2. Load favorites
      try {
        const favs = await apiClient.getFavorites(wsId);
        const favMap = new Set(favs.map((f) => f.docId));
        this.favorites = this.findDocsByIds(this.tree, favMap);
      } catch {
        // keep local
      }

      // 3. Load tags
      try {
        const tags = await apiClient.getTags(wsId);
        if (tags && tags.length > 0) {
          this.tags = tags.map((t) => ({ id: t.id, name: t.name, color: t.color }));
        }
      } catch {
        // keep local
      }

      // 4. Load trash
      try {
        const trashList = await apiClient.getTrashList(wsId);
        this.trash = trashList.map((t) => ({
          id: t.id,
          workspaceId: t.workspaceId,
          title: t.title,
          parentId: t.parentId,
          treePath: t.treePath,
          deletedAt: t.updatedAt,
        }));
      } catch {
        // keep local
      }

      // 5. Load members
      try {
        const members = await apiClient.listMembers(wsId);
        this.members[wsId] = members;
      } catch {
        // keep local
      }

      this.notify();
    } catch (err) {
      console.warn('Failed to refresh workspace data from backend:', err);
    }
  }

  private findDocsByIds(nodes: ExtendedDocNode[], ids: Set<string>): ExtendedDocNode[] {
    const res: ExtendedDocNode[] = [];
    for (const node of nodes) {
      if (ids.has(node.id)) {
        res.push(node);
      }
      if (node.children && node.children.length > 0) {
        res.push(...this.findDocsByIds(node.children, ids));
      }
    }
    return res;
  }

  // --- Workspace APIs ---
  public getWorkspaces(): WorkspaceSummary[] {
    return this.workspaces;
  }

  public getActiveWorkspace(): WorkspaceSummary | null {
    return this.workspaces.find((w) => w.id === this.activeWorkspaceId) || this.workspaces[0] || null;
  }

  public async setActiveWorkspace(id: string): Promise<void> {
    this.activeWorkspaceId = id;
    await this.refreshWorkspaceData(id);
    this.notify();
  }

  public createWorkspace(name: string, slug: string): WorkspaceSummary {
    const ws: WorkspaceSummary = {
      id: `ws-${Date.now()}`,
      name,
      slug,
      ownerId: 'user-current',
      icon: '🚀',
      role: UserRole.OWNER,
      createdAt: new Date().toISOString(),
    };
    this.workspaces.push(ws);
    this.activeWorkspaceId = ws.id;
    this.notify();

    apiClient.createWorkspace(name, slug).then((realWs) => {
      ws.id = realWs.id;
      this.activeWorkspaceId = realWs.id;
      this.refreshWorkspaceData(realWs.id);
    }).catch((e) => console.warn('Workspace create sync failed:', e));

    return ws;
  }

  public async updateWorkspace(
    wsId: string,
    dto: { name?: string; icon?: string },
  ): Promise<WorkspaceSummary> {
    const ws = this.workspaces.find((w) => w.id === wsId);
    if (!ws) {
      throw new Error('未找到指定的工作空间');
    }
    const prevName = ws.name;
    const prevIcon = ws.icon;

    if (dto.name !== undefined) ws.name = dto.name;
    if (dto.icon !== undefined) ws.icon = dto.icon;
    this.notify();

    try {
      const realWs = await apiClient.updateWorkspace(wsId, dto);
      ws.name = realWs.name;
      ws.icon = realWs.icon;
      this.notify();
      return realWs;
    } catch (e: any) {
      const isNetworkErr =
        e instanceof TypeError &&
        (e.message?.includes('fetch') || (e as any).code === 'ECONNREFUSED');
      if (!isNetworkErr) {
        ws.name = prevName;
        ws.icon = prevIcon;
        this.notify();
        console.warn('Workspace update rejected by backend:', e);
        throw e;
      }
      console.warn('Workspace update offline fallback:', e);
      return ws;
    }
  }

  public async deleteWorkspace(wsId: string): Promise<boolean> {
    try {
      await apiClient.deleteWorkspace(wsId);
    } catch (e: any) {
      const isNetworkErr =
        e instanceof TypeError &&
        (e.message?.includes('fetch') || (e as any).code === 'ECONNREFUSED');
      if (!isNetworkErr) {
        console.warn('Workspace delete rejected by backend:', e);
        throw e;
      }
      console.warn('Workspace delete offline fallback:', e);
    }

    delete this.members[wsId];
    this.workspaces = this.workspaces.filter((w) => w.id !== wsId);
    if (this.activeWorkspaceId === wsId) {
      const next = this.workspaces[0];
      if (next) {
        this.activeWorkspaceId = next.id;
        await this.refreshWorkspaceData(next.id);
      } else {
        const fallback = this.createWorkspace('默认团队空间', `default-${Date.now().toString(36)}`);
        this.activeWorkspaceId = fallback.id;
      }
    }
    this.notify();
    return true;
  }

  // --- Audit Logs & Storage ---
  public async getAuditLogs(
    wsId?: string,
    query?: { docId?: string; action?: string; limit?: number; offset?: number },
  ): Promise<AuditLogDto[]> {
    const targetWsId = wsId || this.activeWorkspaceId;
    if (!targetWsId) return [];
    try {
      return await apiClient.getAuditLogs(targetWsId, query);
    } catch (e) {
      console.warn('Failed to fetch audit logs:', e);
      return [];
    }
  }

  public async getStorageStats(wsId?: string): Promise<WorkspaceStorageStatsDto> {
    const targetWsId = wsId || this.activeWorkspaceId;
    if (!targetWsId) {
      return { totalBytes: 0, totalFiles: 0, quotaBytes: 1024 * 1024 * 1024, usedPercentage: 0, topFiles: [] };
    }
    try {
      return await apiClient.getWorkspaceStorageStats(targetWsId);
    } catch (e) {
      console.warn('Failed to fetch storage stats:', e);
      return { totalBytes: 0, totalFiles: 0, quotaBytes: 1024 * 1024 * 1024, usedPercentage: 0, topFiles: [] };
    }
  }

  public async getWorkspaceAttachments(
    wsId?: string,
    query?: { search?: string; limit?: number; offset?: number },
  ): Promise<AttachmentDto[]> {
    const targetWsId = wsId || this.activeWorkspaceId;
    if (!targetWsId) return [];
    try {
      return await apiClient.getWorkspaceAttachments(targetWsId, query);
    } catch (e) {
      console.warn('Failed to fetch attachments:', e);
      return [];
    }
  }

  public async deleteAttachment(attId: string): Promise<boolean> {
    try {
      const res = await apiClient.deleteAttachment(attId);
      return res.success;
    } catch (e) {
      console.warn('Failed to delete attachment:', e);
      throw e;
    }
  }

  // --- Document Tree APIs ---
  public getTree(): ExtendedDocNode[] {
    const syncLockToNodes = (nodes: ExtendedDocNode[]) => {
      for (const node of nodes) {
        const state = this.locks[node.id];
        if (state) {
          if (state.isLocked && state.expiresAt && state.expiresAt < Date.now()) {
            state.isLocked = false;
            state.lockedBy = null;
            state.lockedByName = null;
            state.expiresAt = null;
          }
          node.isLocked = state.isLocked;
          node.lockedBy = state.lockedBy;
        }
        if (node.children && node.children.length > 0) {
          syncLockToNodes(node.children as ExtendedDocNode[]);
        }
      }
    };
    syncLockToNodes(this.tree);
    return this.tree;
  }

  public getAllDocs(): ExtendedDocNode[] {
    const result: ExtendedDocNode[] = [];
    const traverse = (nodes: ExtendedDocNode[]) => {
      for (const node of nodes) {
        result.push(node);
        if (node.children && node.children.length > 0) {
          traverse(node.children);
        }
      }
    };
    traverse(this.tree);
    return result;
  }

  public findDoc(id: string): ExtendedDocNode | null {
    const search = (nodes: ExtendedDocNode[]): ExtendedDocNode | null => {
      for (const node of nodes) {
        if (node.id === id) return node;
        if (node.children) {
          const found = search(node.children);
          if (found) return found;
        }
      }
      return null;
    };
    return search(this.tree);
  }

  public getBreadcrumbTrail(docId: string): BreadcrumbItem[] {
    const current = this.findDoc(docId);
    if (!current) return [];

    let pathIds: string[] = [];
    if (current.treePath) {
      pathIds = current.treePath.split('/').filter(Boolean);
    }
    if (!pathIds.includes(docId)) {
      const trail: string[] = [docId];
      let currParentId = current.parentId;
      while (currParentId) {
        trail.unshift(currParentId);
        const parentNode = this.findDoc(currParentId);
        currParentId = parentNode?.parentId || null;
      }
      pathIds = trail;
    }

    return pathIds.map((id) => {
      const node = this.findDoc(id);
      return {
        id,
        title: node?.title || (id === docId ? current.title : '未知页面'),
        icon: node?.icon || (id === docId ? current.icon : null),
        isCurrent: id === docId,
      };
    });
  }

  public createDoc(arg1?: string | null, arg2?: string, isRestricted: boolean = false): ExtendedDocNode {
    // Support overloaded signatures:
    // createDoc(title, parentId?) AND createDoc(parentId, title?)
    let parentId: string | null = null;
    let title: string = '新建无标题页面';

    if (arg1 !== undefined && arg1 !== null) {
      if (arg2 !== undefined) {
        // If arg1 looks like a parentId or arg2 is title
        if (this.findDoc(arg1) || arg1.startsWith('doc-') || arg1.includes('-')) {
          parentId = arg1;
          title = arg2;
        } else {
          title = arg1;
          parentId = arg2;
        }
      } else {
        title = arg1;
      }
    } else if (arg2 !== undefined) {
      title = arg2;
    }

    const wsId = this.activeWorkspaceId || this.workspaces[0]?.id || 'ws-default';
    const newId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const newNode: ExtendedDocNode = {
      id: newId,
      parentId: parentId || null,
      workspaceId: wsId,
      title: title || '新建无标题页面',
      treePath: parentId ? `/${parentId}/${newId}/` : `/${newId}/`,
      rank: `0|${Date.now()}:`,
      isRestricted: Boolean(isRestricted),
      isLocked: false,
      lockedBy: null,
      children: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (!parentId) {
      this.tree.push(newNode);
    } else {
      const parent = this.findDoc(parentId);
      if (parent) {
        if (!parent.children) parent.children = [];
        parent.children.push(newNode);
      } else {
        this.tree.push(newNode);
      }
    }

    this.notify();

    apiClient.createDocument({
      workspaceId: wsId,
      parentId: parentId || null,
      title: title || '新建无标题页面',
    }).then((created) => {
      newNode.id = created.id;
      newNode.treePath = created.treePath;
      newNode.rank = created.rank;
      this.notify();
    }).catch((e) => console.warn('Create doc backend sync failed:', e));

    return newNode;
  }

  public updateTitle(id: string, title: string): void {
    this.updateDocTitle(id, title);
  }

  public updateDocTitle(id: string, title: string): void {
    const node = this.findDoc(id);
    if (node) {
      node.title = title;
      node.updatedAt = new Date().toISOString();
      this.notify();
    }
    apiClient.updateDocumentTitle(id, title).catch((err) => {
      console.warn('Failed to persist title to backend:', err);
    });
  }

  public updateDocMeta(id: string, meta: { icon?: string | null; cover?: string | null }): void {
    const node = this.findDoc(id);
    if (node) {
      if (meta.icon !== undefined) {
        node.icon = meta.icon;
      }
      if (meta.cover !== undefined) {
        node.cover = meta.cover;
      }
      node.updatedAt = new Date().toISOString();
      this.notify();
    }
    apiClient.updateDocumentMeta(id, meta).catch((err) => {
      console.warn('Failed to persist doc meta to backend:', err);
    });
  }

  public toggleRestricted(id: string): void {
    const node = this.findDoc(id);
    if (node) {
      node.isRestricted = !node.isRestricted;
      node.updatedAt = new Date().toISOString();
      this.notify();
    }
  }

  public updateContentMd(id: string, contentMd: string): void {
    const node = this.findDoc(id);
    if (node) {
      node.contentMd = contentMd;
      node.updatedAt = new Date().toISOString();
      this.notify();
    }
  }

  public moveDoc(
    docId: string,
    targetParentId: string | null,
    prevDocId?: string | null,
    nextDocId?: string | null,
  ): void {
    const node = this.findDoc(docId);
    if (!node) return;

    this.removeDocFromTree(this.tree, docId);

    node.parentId = targetParentId;
    if (targetParentId) {
      const parent = this.findDoc(targetParentId);
      node.treePath = parent ? `${parent.treePath}${docId}/` : `/${targetParentId}/${docId}/`;
      if (parent) {
        if (!parent.children) parent.children = [];
        parent.children.push(node);
      } else {
        this.tree.push(node);
      }
    } else {
      node.treePath = `/${docId}/`;
      this.tree.push(node);
    }

    this.notify();

    apiClient.moveDocument(docId, {
      targetParentId,
      prevDocId: prevDocId || null,
      nextDocId: nextDocId || null,
    }).catch((err) => {
      console.warn('Failed to persist move to backend:', err);
    });
  }

  private removeDocFromTree(nodes: ExtendedDocNode[], docId: string): boolean {
    const idx = nodes.findIndex((n) => n.id === docId);
    if (idx !== -1) {
      nodes.splice(idx, 1);
      return true;
    }
    for (const node of nodes) {
      if (node.children && this.removeDocFromTree(node.children, docId)) {
        return true;
      }
    }
    return false;
  }

  public deleteDoc(id: string): void {
    const node = this.findDoc(id);
    if (node) {
      this.trash.push({
        id: node.id,
        workspaceId: node.workspaceId,
        title: node.title,
        parentId: node.parentId,
        treePath: node.treePath,
        deletedAt: new Date().toISOString(),
      });
      this.removeDocFromTree(this.tree, id);
      this.favorites = this.favorites.filter((f) => f.id !== id);
      this.notify();
    }

    apiClient.softDeleteDocument(id).catch((err) => {
      console.warn('Failed to soft-delete on backend:', err);
    });
  }

  // --- Trash APIs ---
  public getTrash(): TrashItem[] {
    return this.trash;
  }

  public restoreTrash(id: string): void {
    this.restoreDoc(id);
  }

  public restoreDoc(id: string): void {
    const item = this.trash.find((t) => t.id === id);
    if (item) {
      this.trash = this.trash.filter((t) => t.id !== id);
      const restoredNode: ExtendedDocNode = {
        id: item.id,
        parentId: null,
        workspaceId: item.workspaceId,
        title: item.title,
        treePath: `/${item.id}/`,
        rank: `0|${Date.now()}:`,
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        children: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      this.tree.push(restoredNode);
      this.notify();
    }

    apiClient.restoreDocument(id).then(() => {
      if (this.activeWorkspaceId) {
        this.refreshWorkspaceData(this.activeWorkspaceId);
      }
    }).catch((err) => {
      console.warn('Failed to restore document on backend:', err);
    });
  }

  public purgeTrash(id?: string): void {
    if (id) {
      this.purgeDoc(id);
    } else {
      this.emptyTrash();
    }
  }

  public purgeDoc(id: string): void {
    this.trash = this.trash.filter((t) => t.id !== id);
    this.notify();
    apiClient.purgeDocument(id).catch((err) => {
      console.warn('Failed to purge document on backend:', err);
    });
  }

  public emptyTrash(): void {
    this.trash = [];
    this.notify();
    if (this.activeWorkspaceId) {
      apiClient.emptyTrash(this.activeWorkspaceId).catch((err) => {
        console.warn('Failed to empty trash on backend:', err);
      });
    }
  }

  // --- Favorites APIs ---
  public getFavorites(): ExtendedDocNode[] {
    return this.favorites;
  }

  public toggleFavorite(docId: string): void {
    const doc = this.findDoc(docId);
    if (!doc) return;

    const exists = this.favorites.some((f) => f.id === docId);
    if (exists) {
      this.favorites = this.favorites.filter((f) => f.id !== docId);
      doc.isFavorite = false;
      this.notify();
      apiClient.removeFavorite(docId).catch((e) => {
        console.warn('Favorite remove failed on backend:', e);
      });
    } else {
      this.favorites.push(doc);
      doc.isFavorite = true;
      this.notify();
      apiClient.addFavorite(docId).catch((e) => {
        console.warn('Favorite add failed on backend:', e);
      });
    }
  }

  // --- Tags APIs ---
  public getTags(): TagItem[] {
    return this.tags;
  }

  public createTag(name: string, color: string): TagItem {
    const newTag: TagItem = {
      id: `tag-${Date.now()}`,
      name,
      color,
    };
    this.tags.push(newTag);
    this.notify();

    if (this.activeWorkspaceId) {
      apiClient.createTag(this.activeWorkspaceId, name, color).then((res) => {
        newTag.id = res.id;
        this.notify();
      }).catch((err) => {
        console.warn('Failed to create tag on backend:', err);
      });
    }
    return newTag;
  }

  public deleteTag(id: string): void {
    this.tags = this.tags.filter((t) => t.id !== id);
    this.notify();
    apiClient.deleteTag(id).catch((err) => {
      console.warn('Failed to delete tag on backend:', err);
    });
  }

  public attachTag(docId: string, tagId: string): void {
    const doc = this.findDoc(docId);
    if (doc) {
      if (!doc.tags) doc.tags = [];
      if (!doc.tags.includes(tagId)) doc.tags.push(tagId);
      this.notify();
    }
    apiClient.attachTag(docId, tagId).catch((err) => {
      console.warn('Failed to attach tag on backend:', err);
    });
  }

  public detachTag(docId: string, tagId: string): void {
    const doc = this.findDoc(docId);
    if (doc && doc.tags) {
      doc.tags = doc.tags.filter((t) => t !== tagId);
      this.notify();
    }
    apiClient.detachTag(docId, tagId).catch((err) => {
      console.warn('Failed to detach tag on backend:', err);
    });
  }

  // --- Distributed Lock APIs ---
  public getLockState(docId: string): LockState {
    if (!this.locks[docId]) {
      const doc = this.findDoc(docId);
      this.locks[docId] = {
        docId,
        isLocked: doc?.isLocked || false,
        lockedBy: doc?.lockedBy || null,
        lockedByName: doc?.isLocked ? '其他成员' : null,
        expiresAt: doc?.isLocked ? Date.now() + 60000 : null,
      };
    }
    const state = this.locks[docId];
    if (state.isLocked && state.expiresAt && state.expiresAt < Date.now()) {
      state.isLocked = false;
      state.lockedBy = null;
      state.lockedByName = null;
      state.expiresAt = null;
      const node = this.findDoc(docId);
      if (node) {
        node.isLocked = false;
        node.lockedBy = null;
      }
      this.notify();
    }
    return state;
  }

  public acquireLock(
    docId: string,
    userId?: string,
    userName?: string,
  ): { success: boolean; message?: string } {
    const currentUser = apiClient.getCurrentUser();
    const resolvedUserId = userId || currentUser?.id || 'user-current';
    const resolvedUserName = userName || currentUser?.username || 'Alex (我)';

    const defaultExpiresAt = Date.now() + 60000;
    this.locks[docId] = {
      docId,
      isLocked: true,
      lockedBy: resolvedUserId,
      lockedByName: resolvedUserName,
      expiresAt: defaultExpiresAt,
    };
    const node = this.findDoc(docId);
    if (node) {
      node.isLocked = true;
      node.lockedBy = resolvedUserId;
    }
    this.notify();

    apiClient.acquireLock(docId).then((res) => {
      const calculatedExpiresAt = res.expiresInSeconds
        ? Date.now() + res.expiresInSeconds * 1000
        : defaultExpiresAt;
      this.locks[docId] = {
        docId,
        isLocked: res.isLocked,
        lockedBy: res.lockedBy || resolvedUserId,
        lockedByName: resolvedUserName,
        expiresAt: calculatedExpiresAt,
      };
      if (node) {
        node.isLocked = res.isLocked;
        node.lockedBy = res.lockedBy || resolvedUserId;
      }
      this.notify();
    }).catch((err: any) => {
      console.warn('Acquire lock failed on backend:', err);
    });

    return { success: true };
  }

  public unlock(docId: string, _userId?: string): { success: boolean } {
    return this.releaseLock(docId);
  }

  public releaseLock(docId: string): { success: boolean } {
    this.locks[docId] = {
      docId,
      isLocked: false,
      lockedBy: null,
      lockedByName: null,
      expiresAt: null,
    };
    const node = this.findDoc(docId);
    if (node) {
      node.isLocked = false;
      node.lockedBy = null;
    }
    this.notify();
    apiClient.releaseLock(docId).catch(() => {});
    return { success: true };
  }

  public renewLock(docId: string): { success: boolean } {
    const state = this.locks[docId];
    if (state && state.isLocked) {
      state.expiresAt = Date.now() + 60000;
      this.notify();
    }
    apiClient.renewLock(docId).then((res) => {
      if (state && state.isLocked && res.expiresInSeconds) {
        state.expiresAt = Date.now() + res.expiresInSeconds * 1000;
      }
    }).catch(() => {});
    return { success: true };
  }

  // --- Versions APIs ---
  public getVersions(docId: string): DocumentVersionDetail[] {
    return this.versions[docId] || [];
  }

  public async loadVersions(docId: string): Promise<DocumentVersionDetail[]> {
    try {
      const summaries = await apiClient.getVersions(docId);
      if (summaries && Array.isArray(summaries)) {
        const details: DocumentVersionDetail[] = summaries.map((s) => ({
          ...s,
          contentAst: {},
          contentMd: '',
        }));
        this.versions[docId] = details;
        this.notify();
        return details;
      }
    } catch (e) {
      console.warn('loadVersions failed:', e);
    }
    return this.versions[docId] || [];
  }

  public createVersion(docId: string, title: string): DocumentVersionDetail {
    const list = this.versions[docId] || [];
    const nextVer = list.length + 1;
    const doc = this.findDoc(docId);

    const item: DocumentVersionDetail = {
      id: `ver-${Date.now()}`,
      docId,
      versionNum: nextVer,
      title: title || `快照版本 V${nextVer}`,
      changeNote: title || null,
      contentAst: {},
      contentMd: doc?.contentMd || '',
      authorId: 'user-current',
      authorName: 'Alex (我)',
      createdAt: new Date().toISOString(),
    };
    list.unshift(item);
    this.versions[docId] = list;
    this.notify();

    apiClient.createVersion(docId, title).then((res) => {
      item.id = res.id;
      item.versionNum = res.versionNum;
      item.createdAt = res.createdAt;
      this.notify();
    }).catch((e) => console.warn('Create version sync failed:', e));

    return item;
  }

  public restoreVersion(docId: string, versionId: string): ExtendedDocNode | null {
    return this.rollbackVersion(docId, versionId);
  }

  public rollbackVersion(docId: string, versionId: string): ExtendedDocNode | null {
    const doc = this.findDoc(docId);
    const ver = (this.versions[docId] || []).find((v) => v.id === versionId);
    if (doc && ver) {
      doc.contentMd = ver.contentMd;
      doc.updatedAt = new Date().toISOString();
      this.notify();
    }
    apiClient.restoreVersion(docId, versionId).catch((e) => {
      console.warn('Rollback failed on backend:', e);
    });
    return doc;
  }

  // --- Comments APIs ---
  public getComments(docId: string): CommentDto[] {
    return this.comments[docId] || [];
  }

  public async loadComments(docId: string): Promise<CommentDto[]> {
    try {
      const list = await apiClient.getComments(docId);
      if (list && Array.isArray(list)) {
        this.comments[docId] = list;
        this.notify();
        return list;
      }
    } catch (e) {
      console.warn('loadComments failed:', e);
    }
    return this.comments[docId] || [];
  }

  public addComment(
    docId: string,
    content: string,
    quoteText?: string,
  ): CommentDto {
    const list = this.comments[docId] || [];
    const currentUser = apiClient.getCurrentUser();

    const c: CommentDto = {
      id: `cmt-${Date.now()}`,
      docId,
      parentId: null,
      anchorMarkId: null,
      content,
      isResolved: false,
      authorId: currentUser?.id || 'user-current',
      authorName: currentUser?.username || 'Alex (我)',
      authorAvatar: currentUser?.avatarUrl || null,
      replies: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    list.push(c);
    this.comments[docId] = list;
    this.notify();

    apiClient.createComment(docId, content, quoteText).then((res) => {
      c.id = res.id;
      this.notify();
    }).catch((e) => console.warn('Add comment failed on backend:', e));

    return c;
  }

  public addReply(docId: string, parentId: string, content: string): CommentDto {
    const list = this.comments[docId] || [];
    const currentUser = apiClient.getCurrentUser();

    const reply: CommentDto = {
      id: `cmt-${Date.now()}`,
      docId,
      parentId,
      anchorMarkId: null,
      content,
      isResolved: false,
      authorId: currentUser?.id || 'user-current',
      authorName: currentUser?.username || 'Alex (我)',
      authorAvatar: currentUser?.avatarUrl || null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const parent = list.find((c) => c.id === parentId);
    if (parent) {
      if (!parent.replies) parent.replies = [];
      parent.replies.push(reply);
    } else {
      list.push(reply);
    }
    this.comments[docId] = list;
    this.notify();

    apiClient.createComment(docId, content).then((res) => {
      reply.id = res.id;
      this.notify();
    }).catch((e) => console.warn('Add reply failed on backend:', e));

    return reply;
  }

  public toggleResolveComment(docId: string, commentId: string): void {
    this.resolveComment(docId, commentId);
  }

  public resolveComment(docId: string, commentId: string): void {
    const list = this.comments[docId] || [];
    const c = list.find((item) => item.id === commentId);
    if (c) {
      c.isResolved = !c.isResolved;
      c.updatedAt = new Date().toISOString();
      this.notify();
      apiClient.resolveComment(commentId, c.isResolved).catch((e) => {
        console.warn('Resolve comment failed on backend:', e);
      });
    }
  }

  public deleteComment(docId: string, commentId: string): void {
    const list = this.comments[docId] || [];
    this.comments[docId] = list.filter((item) => item.id !== commentId);
    this.notify();
    apiClient.deleteComment(commentId).catch((e) => {
      console.warn('Delete comment failed on backend:', e);
    });
  }

  // --- Shares APIs ---
  public getShares(docId: string): DocShareItem[] {
    return this.shares[docId] || [];
  }

  public async loadShares(docId: string): Promise<DocShareItem[]> {
    try {
      const list = await apiClient.getShares(docId);
      if (list && Array.isArray(list)) {
        this.shares[docId] = list.map((s) => ({
          id: s.id,
          docId: s.docId,
          shareToken: s.shareToken,
          permission: s.permission,
          allowExport: s.allowExport,
          hasPassword: s.hasPassword,
          expiresAt: s.expiresAt,
          createdAt: s.createdAt,
        }));
        this.notify();
        return this.shares[docId];
      }
    } catch (e) {
      console.warn('loadShares failed:', e);
    }
    return this.shares[docId] || [];
  }

  public createShare(
    docId: string,
    permission: SharePermission,
    allowExportOrPassword?: boolean | string,
    passwordOrExpires?: string | number | null,
    expiresInDays?: number | null,
  ): DocShareItem {
    const list = this.shares[docId] || [];
    let allowExport = false;
    let password: string | undefined = undefined;
    let expiresDays: number | null = null;

    if (typeof allowExportOrPassword === 'boolean') {
      allowExport = allowExportOrPassword;
      if (typeof passwordOrExpires === 'string') password = passwordOrExpires;
      if (typeof expiresInDays === 'number') expiresDays = expiresInDays;
    } else if (typeof allowExportOrPassword === 'string') {
      password = allowExportOrPassword;
    }

    const item: DocShareItem = {
      id: `share-${Date.now()}`,
      docId,
      shareToken: `token-${Math.random().toString(36).slice(2, 10)}`,
      permission,
      allowExport,
      hasPassword: !!password,
      password,
      expiresAt: expiresDays ? new Date(Date.now() + expiresDays * 86400000).toISOString() : null,
      createdAt: new Date().toISOString(),
    };
    list.push(item);
    this.shares[docId] = list;
    this.notify();

    apiClient.createShare(docId, {
      permission: permission.toString(),
      password,
      expiresAt: item.expiresAt,
      allowExport,
    }).then((res) => {
      item.id = res.id;
      item.shareToken = res.shareToken;
      this.notify();
    }).catch((e) => console.warn('Create share failed on backend:', e));

    return item;
  }

  public revokeShare(docIdOrShareId: string, shareId?: string): void {
    const targetShareId = shareId || docIdOrShareId;
    for (const docId of Object.keys(this.shares)) {
      this.shares[docId] = this.shares[docId].filter((s) => s.id !== targetShareId);
    }
    this.notify();
    apiClient.deleteShare(targetShareId).catch((e) => {
      console.warn('Revoke share failed on backend:', e);
    });
  }

  // --- Search APIs ---
  public search(query: string): { doc: ExtendedDocNode; matchedSnippet: string }[] {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    const results: { doc: ExtendedDocNode; matchedSnippet: string }[] = [];

    const search = (nodes: ExtendedDocNode[]) => {
      for (const node of nodes) {
        let matchedSnippet = '';
        if (node.title.toLowerCase().includes(q)) {
          matchedSnippet = node.title;
        } else if (node.contentMd && node.contentMd.toLowerCase().includes(q)) {
          const idx = node.contentMd.toLowerCase().indexOf(q);
          const start = Math.max(0, idx - 20);
          const end = Math.min(node.contentMd.length, idx + 40);
          matchedSnippet = `...${node.contentMd.slice(start, end)}...`;
        }
        if (matchedSnippet) {
          results.push({ doc: node, matchedSnippet });
        }
        if (node.children) search(node.children);
      }
    };
    search(this.tree);
    return results;
  }

  public searchDocs(query: string): ExtendedDocNode[] {
    return this.search(query).map((r) => r.doc);
  }

  // --- Members APIs ---
  public getMembers(wsId?: string): WorkspaceMemberDto[] {
    const targetWsId = wsId || this.activeWorkspaceId || 'ws-default';
    return this.members[targetWsId] || [];
  }

  public setMembers(wsId: string, members: WorkspaceMemberDto[]): void {
    this.members[wsId] = members;
    this.notify();
  }

  public async inviteMember(
    email: string,
    role: UserRole,
    wsId?: string,
  ): Promise<WorkspaceMemberDto> {
    const targetWsId = wsId || this.activeWorkspaceId || 'ws-default';
    if (!this.members[targetWsId]) {
      this.members[targetWsId] = [];
    }

    try {
      const realMember = await apiClient.addMember(targetWsId, email, role.toString());
      this.members[targetWsId] = this.members[targetWsId].filter(
        (m) => m.id !== realMember.id && m.userId !== realMember.userId,
      );
      this.members[targetWsId].push(realMember);
      this.notify();
      return realMember;
    } catch (err: any) {
      const isNetworkErr =
        err instanceof TypeError &&
        (err.message?.includes('fetch') || (err as any).code === 'ECONNREFUSED');
      if (isNetworkErr) {
        const fallbackMember: WorkspaceMemberDto = {
          id: `mem-${Date.now()}`,
          userId: `user-${Date.now()}`,
          email,
          username: email.split('@')[0],
          avatarUrl: `https://api.dicebear.com/7.x/avataaars/svg?seed=${email}`,
          role,
          joinedAt: new Date().toISOString(),
        };
        this.members[targetWsId].push(fallbackMember);
        this.notify();
        return fallbackMember;
      }
      throw err;
    }
  }

  public async updateMemberRole(
    memberId: string,
    newRole: UserRole,
    wsId?: string,
  ): Promise<WorkspaceMemberDto> {
    const targetWsId = wsId || this.activeWorkspaceId || 'ws-default';
    const list = this.members[targetWsId] || [];
    const prevMember = list.find((item) => item.id === memberId);
    const oldRole = prevMember?.role;

    if (prevMember) {
      prevMember.role = newRole;
      this.notify();
    }

    try {
      const updated = await apiClient.updateMemberRole(targetWsId, memberId, newRole.toString());
      if (prevMember) {
        prevMember.role = updated.role;
      }
      this.notify();
      return updated;
    } catch (e: any) {
      const isNetworkErr =
        e instanceof TypeError &&
        (e.message?.includes('fetch') || (e as any).code === 'ECONNREFUSED');
      if (!isNetworkErr) {
        if (prevMember && oldRole !== undefined) {
          prevMember.role = oldRole;
          this.notify();
        }
        console.warn('Update member role failed on backend:', e);
        throw e;
      }
      console.warn('Update member role offline fallback:', e);
      return prevMember!;
    }
  }

  public async removeMember(memberId: string, wsId?: string): Promise<boolean> {
    const targetWsId = wsId || this.activeWorkspaceId || 'ws-default';
    const originalList = this.members[targetWsId] ? [...this.members[targetWsId]] : [];

    if (this.members[targetWsId]) {
      this.members[targetWsId] = this.members[targetWsId].filter((m) => m.id !== memberId);
      this.notify();
    }

    try {
      await apiClient.removeMember(targetWsId, memberId);
      return true;
    } catch (e: any) {
      const isNetworkErr =
        e instanceof TypeError &&
        (e.message?.includes('fetch') || (e as any).code === 'ECONNREFUSED');
      if (!isNetworkErr) {
        this.members[targetWsId] = originalList;
        this.notify();
        console.warn('Remove member failed on backend:', e);
        throw e;
      }
      console.warn('Remove member offline fallback:', e);
      return true;
    }
  }
}

export const kbStore = new KnowledgeBaseStore();
