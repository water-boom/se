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
import { apiClient, ApiRequestError } from './apiClient';

export interface ExtendedDocNode extends Omit<DocumentTreeNode, 'children' | 'tags'> {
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
  disableCopy?: boolean;
  hasPassword: boolean;
  expiresAt: string | null;
  createdAt: string;
}

export interface LockState {
  docId: string;
  isLocked: boolean;
  lockedBy: string | null;
  lockedByName: string | null;
  lockedAt: string | null;
  lockReason: string | null;
}

export interface TagItem {
  id: string;
  name: string;
  color: string;
}

const STORAGE_KEY = 'syncnote_local_cache_v2';

const defaultTags: TagItem[] = [
  { id: 'tag-arch', name: '核心架构', color: '#B8422C' },
  { id: 'tag-spec', name: '设计系统', color: '#2F6F4E' },
  { id: 'tag-crdt', name: 'CRDT', color: '#5C5B57' },
  { id: 'tag-core', name: '指南', color: '#8B6F47' },
];

function isOfflineOrUnavailableError(e: any): boolean {
  if (e instanceof TypeError && e.message?.includes('fetch')) return true;
  if (e instanceof ApiRequestError && (e.status === 501 || e.status === 502 || e.status === 503 || e.status === 504)) return true;
  if ((e as any)?.code === 'ECONNREFUSED' || (e as any)?.code === 'ENOTFOUND') return true;
  return false;
}

export class KnowledgeBaseStore {
  private storageKey: string | null = null;
  private storageUserId: string | null = null;
  private sessionGeneration = 0;
  private initPromise: Promise<void> | null = null;
  private titleUpdates = new Map<string, Promise<void>>();
  private documentSaveBarriers = new Map<string, () => Promise<void>>();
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

  public prepareUser(userId: string): void {
    if (this.storageUserId === userId) return;
    this.sessionGeneration++;
    this.documentSaveBarriers.clear();
    this.initPromise = null;
    this.storageUserId = userId;
    this.storageKey = `${STORAGE_KEY}:${userId}`;
    this.tree = [];
    this.workspaces = [];
    this.activeWorkspaceId = '';
    this.favorites = [];
    this.trash = [];
    this.tags = [...defaultTags];
    this.members = {};
    this.comments = {};
    this.versions = {};
    this.shares = {};
    this.locks = {};
    this.loadFromStorage();
  }

  public suspendUser(): void {
    this.sessionGeneration++;
    this.documentSaveBarriers.clear();
    this.storageUserId = null;
    this.storageKey = null;
    this.initPromise = null;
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
    if (!this.storageKey || typeof window === 'undefined' || !window.localStorage) return;
    try {
      const data = localStorage.getItem(this.storageKey);
      if (data) {
        const parsed = JSON.parse(data);
        if (parsed.tree) this.tree = parsed.tree;
        if (parsed.workspaces) this.workspaces = parsed.workspaces;
        if (parsed.activeWorkspaceId) this.activeWorkspaceId = parsed.activeWorkspaceId;
        if (parsed.favorites) {
          const seenFavs = new Set<string>();
          this.favorites = (parsed.favorites as ExtendedDocNode[]).filter((f) => {
            if (!f?.id || seenFavs.has(f.id)) return false;
            seenFavs.add(f.id);
            return true;
          });
        }
        if (parsed.trash) this.trash = parsed.trash;
        if (parsed.tags) this.tags = parsed.tags;
        if (parsed.members) this.members = parsed.members;
        if (parsed.comments) this.comments = parsed.comments;
        if (parsed.versions) this.versions = parsed.versions;
        if (parsed.shares) this.shares = parsed.shares;
        if (parsed.locks) this.locks = parsed.locks;

        // Migrate legacy SyncNote workspace/seed display names to Noter
        let migratedLegacyBrand = false;
        this.workspaces = this.workspaces.map((ws) => {
          if (ws.name === 'SyncNote 团队工作空间') {
            migratedLegacyBrand = true;
            return { ...ws, name: 'Noter 知识工坊' };
          }
          return ws;
        });
        const migrateDocTitle = (node: ExtendedDocNode): ExtendedDocNode => {
          let nextTitle = node.title;
          if (nextTitle === '欢迎使用 SyncNote 团队知识库 (Notion 风格)') {
            nextTitle = 'Noter 协作工坊概览';
            migratedLegacyBrand = true;
          }
          const nextChildren = node.children ? node.children.map(migrateDocTitle) : [];
          return nextTitle === node.title && nextChildren === node.children
            ? node
            : { ...node, title: nextTitle, children: nextChildren };
        };
        this.tree = this.tree.map(migrateDocTitle);
        this.favorites = this.favorites.map(migrateDocTitle);
        if (migratedLegacyBrand) {
          this.saveToStorage();
        }
      }
    } catch {
      // ignore
    }
  }

  private saveToStorage() {
    if (!this.storageKey || typeof window === 'undefined' || !window.localStorage) return;
    try {
      localStorage.setItem(
        this.storageKey,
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

  public init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    const generation = this.sessionGeneration;
    const task = this.initialize(generation);
    this.initPromise = task;
    void task.finally(() => { if (this.initPromise === task) this.initPromise = null; });
    return task;
  }

  private async initialize(generation: number): Promise<void> {
    try {
            await apiClient.ensureAuth();
      if (generation !== this.sessionGeneration) return;

            let wsList = await apiClient.listWorkspaces();
      if (generation !== this.sessionGeneration) return;
      if (!wsList || wsList.length === 0) {
        const defaultWs = await apiClient.createWorkspace(
          'Noter 研发工坊',
          `noter-studio-${Date.now().toString(36)}`,
        );
        if (generation !== this.sessionGeneration) return;
        wsList = [defaultWs];
      }
      this.workspaces = wsList;

      if (!this.activeWorkspaceId || !wsList.find((w) => w.id === this.activeWorkspaceId)) {
        this.activeWorkspaceId = wsList[0].id;
      }

      await this.refreshWorkspaceData(this.activeWorkspaceId);
      if (generation !== this.sessionGeneration) return;
      this.notify();
    } catch (err) {
      console.warn('Backend sync failed, running in local fallback mode:', err);
      if (this.workspaces.length === 0) {
        this.workspaces = [
          {
            id: 'ws-default',
            name: 'Noter 知识工坊',
            slug: 'workspace-default',
            ownerId: 'user-current',
            icon: 'emblem:folio',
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
            title: '2026 架构蓝图与协作工坊概览',
            icon: 'emblem:compass',
            cover: 'plate:topo',
            parentId: null,
            rank: '0|hzzzzz:',
            treePath: 'doc-welcome',
            isRestricted: false,
            isLocked: false,
            lockedBy: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            contentMd:
              '一座经得起时间考验的团队知识库，应当如精装建筑年鉴般静谧、克制而秩序井然。Noter 将本地优先协同引擎与编辑级排版融合，让深度写作与团队评审回归文字本身。\n\n## 核心设计原则\n\n- **实时协同编辑**：多人并发编辑与亚秒级状态收敛\n- **层级知识目录**：Base-36 LexoRank 排序与自由块级拖拽\n- **定稿治理保护**：三层复合权限模型与独立定稿锁定\n- **版本快照回溯**：前向版本历史与逐行差异审阅',
            tags: ['tag-arch', 'tag-spec'],
            isFavorite: true,
            children: [
              {
                id: 'doc-guide',
                workspaceId: this.activeWorkspaceId,
                title: '快捷键与静谧编辑指南',
                icon: 'emblem:folio',
                cover: 'plate:washi',
                parentId: 'doc-welcome',
                rank: '0|i00000:',
                treePath: 'doc-welcome.doc-guide',
                isRestricted: false,
                isLocked: false,
                lockedBy: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                contentMd:
                  '## 常用排版与导航\n\n- 在段落行首键入 `/` 呼出排版块指令菜单\n- 使用 `Ctrl+K` 唤醒全局命令与文稿检索\n- 使用 `Ctrl+.` 隐去侧边边界进入专注写作模式',
                tags: ['tag-core'],
                isFavorite: false,
                children: [],
              },
              {
                id: 'doc-arch',
                workspaceId: this.activeWorkspaceId,
                title: '系统架构与 CRDT 收敛规范',
                icon: 'emblem:layers',
                cover: 'plate:bauhaus',
                parentId: 'doc-welcome',
                rank: '0|i00001:',
                treePath: 'doc-welcome.doc-arch',
                isRestricted: false,
                isLocked: false,
                lockedBy: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                contentMd:
                  '## 分层架构概览\n\n1. 前端编辑画布：React 18 + Tiptap v3 + 纸墨设计系统\n2. 核心业务服务：NestJS + Prisma + PostgreSQL\n3. 实时协同引擎：Hocuspocus + Yjs + Redis Pub/Sub',
                tags: ['tag-arch', 'tag-crdt'],
                isFavorite: true,
                children: [],
              },
            ],
          },
        ];
        this.favorites = this.findDocsByIds(this.tree, new Set(['doc-welcome', 'doc-arch']));
        this.comments['doc-welcome'] = [
          {
            id: 'cm-demo-1',
            docId: 'doc-welcome',
            parentId: null,
            anchorMarkId: null,
            content: '三栏工作台与右侧边注式评审配合得很好，长文审阅不需要离开正文上下文。',
            isResolved: false,
            authorId: 'user-alex',
            authorName: 'Alex Chen',
            authorAvatar: null,
            replies: [],
            createdAt: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
            updatedAt: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
          },
        ];
        if (!this.versions['doc-welcome'] || this.versions['doc-welcome'].length === 0) {
          this.versions['doc-welcome'] = [
            {
              id: 'ver-demo-2',
              docId: 'doc-welcome',
              versionNum: 2,
              title: '2026 架构蓝图与协作工坊概览',
              changeNote: '补充定稿治理锁与前向版本回溯章节',
              authorId: 'user-current',
              authorName: '体验用户',
              createdAt: new Date(Date.now() - 35 * 60 * 1000).toISOString(),
              contentAst: {},
              contentMd:
                '一座经得起时间考验的团队知识库，应当如精装建筑年鉴般静谧、克制而秩序井然。Noter 将本地优先协同引擎与编辑级排版融合，让深度写作与团队评审回归文字本身。\n\n## 核心设计原则\n\n- **实时协同编辑**：多人并发编辑与亚秒级状态收敛\n- **层级知识目录**：Base-36 LexoRank 排序与自由块级拖拽\n- **定稿治理保护**：三层复合权限模型与独立定稿锁定\n- **版本快照回溯**：前向版本历史与逐行差异审阅',
            },
            {
              id: 'ver-demo-1',
              docId: 'doc-welcome',
              versionNum: 1,
              title: '2026 架构蓝图与协作工坊概览',
              changeNote: '初始化 Noter 知识工坊架构概览初稿',
              authorId: 'user-alex',
              authorName: 'Alex Chen',
              createdAt: new Date(Date.now() - 120 * 60 * 1000).toISOString(),
              contentAst: {},
              contentMd:
                '一座经得起时间考验的团队知识库，应当如精装建筑年鉴般静谧、克制而秩序井然。\n\n## 核心设计原则\n\n- **实时协同编辑**：多人并发编辑\n- **层级知识目录**：支持无限嵌套与拖拽排序',
            },
          ];
        }
      }
      this.notify();
    }
  }

  public async refreshWorkspaceData(wsId: string): Promise<void> {
    const generation = this.sessionGeneration;
    const isCurrent = () => generation === this.sessionGeneration && this.activeWorkspaceId === wsId;
    try {
            let rawTree = await apiClient.getTree(wsId);
      if (!isCurrent()) return;
      if (!rawTree || rawTree.length === 0) {
        // Create initial welcome documents
        const welcomeDoc = await apiClient.createDocument({
          workspaceId: wsId,
          title: 'Noter 协作工坊概览',
        });
        if (!isCurrent()) return;
        await apiClient.createDocument({
          workspaceId: wsId,
          parentId: welcomeDoc.id,
          title: '快速上手与操作指南',
        });
        if (!isCurrent()) return;
        rawTree = await apiClient.getTree(wsId);
        if (!isCurrent()) return;
      }
      const mapRawNodes = (nodes: any[]): ExtendedDocNode[] =>
        (nodes || []).map((n: any) => ({
          ...n,
          tags: Array.isArray(n.tags)
            ? n.tags.map((t: any) => (typeof t === 'string' ? t : t.id))
            : [],
          children: n.children ? mapRawNodes(n.children) : [],
        }));
      this.tree = mapRawNodes(rawTree as any[]);
      const initLocks = (nodes: ExtendedDocNode[]) => {
        for (const n of nodes) {
          if (n.isLocked) {
            this.locks[n.id] = {
              docId: n.id,
              isLocked: true,
              lockedBy: n.lockedBy,
              lockedByName: this.locks[n.id]?.lockedByName || '协作者',
              lockedAt: n.lockedAt ?? null,
              lockReason: n.lockReason ?? null,
            };
          } else {
            this.locks[n.id] = {
              docId: n.id,
              isLocked: false,
              lockedBy: null,
              lockedByName: null,
              lockedAt: null,
              lockReason: null,
            };
          }
          if (n.children && n.children.length > 0) {
            initLocks(n.children as ExtendedDocNode[]);
          }
        }
      };
      initLocks(this.tree);

            try {
        const favs = await apiClient.getFavorites(wsId);
        if (!isCurrent()) return;
        const favMap = new Set(favs.map((f) => f.docId));
        this.favorites = this.findDocsByIds(this.tree, favMap);
        const markFavorites = (nodes: ExtendedDocNode[]) => nodes.forEach((node) => {
          node.isFavorite = favMap.has(node.id);
          if (node.children) markFavorites(node.children);
        });
        markFavorites(this.tree);
      } catch {
        // keep local
      }

            try {
        const tags = await apiClient.getTags(wsId);
        if (!isCurrent()) return;
        if (tags && tags.length > 0) {
          this.tags = tags.map((t) => ({ id: t.id, name: t.name, color: t.color }));
        }
      } catch {
        // keep local
      }

            try {
        const trashList = await apiClient.getTrashList(wsId);
        if (!isCurrent()) return;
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

            try {
        const members = await apiClient.listMembers(wsId);
        if (!isCurrent()) return;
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

    public getWorkspaces(): WorkspaceSummary[] {
    return this.workspaces;
  }

  public getActiveWorkspace(): WorkspaceSummary | null {
    return this.workspaces.find((w) => w.id === this.activeWorkspaceId) || this.workspaces[0] || null;
  }

  public async setActiveWorkspace(id: string): Promise<void> {
    this.activeWorkspaceId = id;
    this.tree = [];
    this.favorites = [];
    this.trash = [];
    this.notify();
    await this.refreshWorkspaceData(id);
    this.notify();
  }

  public async createWorkspace(name: string, slug: string): Promise<WorkspaceSummary> {
    const generation = this.sessionGeneration;
    try {
      const ws = await apiClient.createWorkspace(name, slug);
      if (generation !== this.sessionGeneration) return ws;
      this.workspaces.push(ws);
      await this.setActiveWorkspace(ws.id);
      return ws;
    } catch (err: any) {
      if (!isOfflineOrUnavailableError(err)) {
        throw err;
      }
      const fallbackWs: WorkspaceSummary = {
        id: `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        slug,
        ownerId: 'user-default',
        icon: '📚',
        role: UserRole.OWNER,
        createdAt: new Date().toISOString(),
      };
      this.workspaces.push(fallbackWs);
      this.activeWorkspaceId = fallbackWs.id;
      this.notify();
      return fallbackWs;
    }
  }

  public async updateWorkspace(
    wsId: string,
    dto: { name?: string; icon?: string; storageQuotaBytes?: number },
  ): Promise<WorkspaceSummary> {
    const ws = this.workspaces.find((w) => w.id === wsId);
    if (!ws) {
      throw new Error('未找到指定的工作空间');
    }
    const prevName = ws.name;
    const prevIcon = ws.icon;
    const prevQuota = ws.storageQuotaBytes;

    if (dto.name !== undefined) ws.name = dto.name;
    if (dto.icon !== undefined) ws.icon = dto.icon;
    if (dto.storageQuotaBytes !== undefined) ws.storageQuotaBytes = dto.storageQuotaBytes;
    this.notify();

    try {
      const realWs = await apiClient.updateWorkspace(wsId, dto);
      ws.name = realWs.name;
      ws.icon = realWs.icon;
      if (realWs.storageQuotaBytes !== undefined) ws.storageQuotaBytes = realWs.storageQuotaBytes;
      this.notify();
      return realWs;
    } catch (e: any) {
      if (!isOfflineOrUnavailableError(e)) {
        ws.name = prevName;
        ws.icon = prevIcon;
        ws.storageQuotaBytes = prevQuota;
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
      if (!isOfflineOrUnavailableError(e)) {
        console.warn('Workspace delete rejected by backend:', e);
        throw e;
      }
      console.warn('Workspace delete offline fallback:', e);
    }

    delete this.members[wsId];
    this.workspaces = this.workspaces.filter((w) => w.id !== wsId);
    if (this.workspaces.length === 0) {
      const fallback = await this.createWorkspace('默认团队空间', `default-${Date.now().toString(36)}`);
      this.activeWorkspaceId = fallback.id;
    } else if (this.activeWorkspaceId === wsId) {
      const next = this.workspaces[0];
      this.activeWorkspaceId = next.id;
      await this.refreshWorkspaceData(next.id);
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

    public getTree(): ExtendedDocNode[] {
    const syncLockToNodes = (nodes: ExtendedDocNode[]) => {
      nodes.sort((left, right) => left.rank < right.rank ? -1 : left.rank > right.rank ? 1 : 0);
      for (const node of nodes) {
        const state = this.locks[node.id];
        if (state) {
          node.isLocked = state.isLocked;
          node.lockedBy = state.lockedBy;
          node.lockedAt = state.lockedAt;
          node.lockReason = state.lockReason;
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

  public async createDoc(
    arg1?: string | null,
    arg2?: string,
    isRestricted: boolean = false,
  ): Promise<ExtendedDocNode> {
    let parentId: string | null = null;
    let title: string = '新建无标题页面';

    if (arg1 !== undefined && arg1 !== null) {
      if (arg2 !== undefined) {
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
    let created: any;
    try {
      created = await apiClient.createDocument({
        workspaceId: wsId,
        parentId,
        title: title || '新建无标题页面',
        ...(isRestricted ? { isRestricted: true } : {}),
      });
    } catch (err: any) {
      if (!isOfflineOrUnavailableError(err)) {
        throw err;
      }
      const newId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      created = {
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
    }

    const newNode: ExtendedDocNode = {
      id: created.id,
      parentId: created.parentId,
      workspaceId: created.workspaceId,
      title: created.title,
      treePath: created.treePath,
      rank: created.rank,
      isRestricted: created.isRestricted,
      isLocked: created.isLocked,
      lockedBy: created.lockedBy,
      children: [],
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    };

    // 校验工作空间匹配，防止异步请求竞态污染当前视图
    if ((this.activeWorkspaceId || this.workspaces[0]?.id) !== wsId || this.findDoc(created.id)) return newNode;
    if (!created.parentId) {
      this.tree.push(newNode);
    } else {
      const parent = this.findDoc(created.parentId);
      if (parent) {
        if (!parent.children) parent.children = [];
        parent.children.push(newNode);
      } else {
        await this.refreshWorkspaceData(wsId);
        return newNode;
      }
    }

    this.notify();
    return newNode;
  }

  public updateTitle(id: string, title: string): Promise<void> {
    return this.updateDocTitle(id, title);
  }

  public async updateDocTitle(id: string, title: string): Promise<void> {
    const generation = this.sessionGeneration;
    const previous = this.titleUpdates.get(id) || Promise.resolve();
    const update = previous.catch(() => {}).then(async () => {
      if (generation !== this.sessionGeneration) throw new Error('账号已切换，请重新操作');
      const result = await apiClient.updateDocumentTitle(id, title);
      if (generation !== this.sessionGeneration) return;
      const node = this.findDoc(id);
      if (node) {
        node.title = result.title;
        node.updatedAt = result.updatedAt;
        this.notify();
      }
    });
    this.titleUpdates.set(id, update);
    try { await update; }
    finally { if (this.titleUpdates.get(id) === update) this.titleUpdates.delete(id); }
  }

  public updateDocMeta(id: string, meta: { icon?: string | null; cover?: string | null }): void {
    const node = this.findDoc(id);
    if (!node) return;

    const iconChanged = meta.icon !== undefined && meta.icon !== node.icon;
    const coverChanged = meta.cover !== undefined && meta.cover !== node.cover;
    if (!iconChanged && !coverChanged) {
      return;
    }

    if (iconChanged) {
      node.icon = meta.icon ?? null;
    }
    if (coverChanged) {
      node.cover = meta.cover ?? null;
    }
    node.updatedAt = new Date().toISOString();
    this.notify();
    apiClient.updateDocumentMeta(id, meta).catch((err) => {
      console.warn('Failed to persist doc meta to backend:', err);
    });
  }

  public async toggleRestricted(id: string): Promise<void> {
    const node = this.findDoc(id);
    if (node) {
      const desired = !node.isRestricted;
      try {
        const result = await apiClient.setDocumentAcls(id, { isRestricted: desired, whitelist: [] });
        node.isRestricted = result.isRestricted;
      } catch (error) {
        if (!isOfflineOrUnavailableError(error)) throw error;
        node.isRestricted = desired;
      }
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

  public async moveDoc(
    docId: string,
    targetParentId: string | null,
    prevDocId?: string | null,
    nextDocId?: string | null,
  ): Promise<void> {
    const node = this.findDoc(docId);
    if (!node) throw new Error('文档不在当前目录中');

    const moved = await apiClient.moveDocument(docId, {
      targetParentId,
      prevRank: prevDocId ? this.findDoc(prevDocId)?.rank : undefined,
      nextRank: nextDocId ? this.findDoc(nextDocId)?.rank : undefined,
    });
    if ((this.activeWorkspaceId || this.workspaces[0]?.id) !== moved.workspaceId) return;
    const currentNode = this.findDoc(docId);
    if (!currentNode || (moved.parentId && !this.findDoc(moved.parentId))) {
      await this.refreshWorkspaceData(moved.workspaceId);
      return;
    }
    const oldPath = currentNode.treePath;
    const updatePath = (item: ExtendedDocNode) => {
      if (item.treePath.startsWith(oldPath)) item.treePath = moved.treePath + item.treePath.slice(oldPath.length);
      item.children?.forEach(updatePath);
    };
    updatePath(currentNode);

    this.removeDocFromTree(this.tree, docId);
    currentNode.parentId = moved.parentId;
    currentNode.rank = moved.rank;
    currentNode.updatedAt = moved.updatedAt;
    if (moved.parentId) {
      const parent = this.findDoc(moved.parentId)!;
      if (!parent.children) parent.children = [];
      parent.children.push(currentNode);
    } else {
      this.tree.push(currentNode);
    }

    this.notify();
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

  public async deleteDoc(id: string): Promise<void> {
    const node = this.findDoc(id);
    if (!node) throw new Error('文档不在当前目录中');
    const result = await apiClient.softDeleteDocument(id);
    if (!result.success) throw new Error('服务端未确认删除');
    if ((this.activeWorkspaceId || this.workspaces[0]?.id) === node.workspaceId && this.findDoc(id)) {
      this.trash.push({
        id: node.id,
        workspaceId: node.workspaceId,
        title: node.title,
        parentId: node.parentId,
        treePath: node.treePath,
        deletedAt: new Date().toISOString(),
      });
      this.removeDocFromTree(this.tree, id);
      this.favorites = this.favorites.filter((f) => !f.treePath.startsWith(node.treePath));
      this.notify();
    }

  }

    public getTrash(): TrashItem[] {
    return this.trash;
  }

  public async loadTrash(wsId: string): Promise<TrashItem[]> {
    const generation = this.sessionGeneration;
    const list = await apiClient.getTrashList(wsId);
    if (generation !== this.sessionGeneration || this.activeWorkspaceId !== wsId) return [];
    this.trash = list.map((item) => ({ id: item.id, workspaceId: item.workspaceId,
      title: item.title, parentId: item.parentId, treePath: item.treePath, deletedAt: item.updatedAt }));
    this.notify();
    return this.trash;
  }

  public async restoreTrash(id: string): Promise<void> {
    const generation = this.sessionGeneration;
    const restored = await apiClient.restoreDocument(id);
    if (generation !== this.sessionGeneration || this.activeWorkspaceId !== restored.workspaceId) return;
    this.trash = this.trash.filter((item) => item.id !== id);
    await this.refreshWorkspaceData(restored.workspaceId);
    this.notify();
  }

  public async purgeTrash(id?: string): Promise<void> {
    const generation = this.sessionGeneration;
    if (id) {
      const target = this.trash.find((item) => item.id === id);
      const result = await apiClient.purgeDocument(id);
      if (!result.success) throw new Error('服务端未确认删除');
      if (generation !== this.sessionGeneration) return;
      this.trash = this.trash.filter((item) => item.id !== id && (!target || !item.treePath.startsWith(target.treePath)));
    } else {
      const wsId = this.activeWorkspaceId;
      if (!wsId) throw new Error('未选择工作空间');
      const result = await apiClient.emptyTrash(wsId);
      if (!result.success) throw new Error('服务端未确认清空');
      if (generation !== this.sessionGeneration || this.activeWorkspaceId !== wsId) return;
      this.trash = [];
    }
    this.notify();
  }

    public getFavorites(): ExtendedDocNode[] {
    return this.favorites;
  }

  public async toggleFavorite(docId: string): Promise<void> {
    const doc = this.findDoc(docId);
    if (!doc) throw new Error('文档不在当前目录中');

    const exists = this.favorites.some((f) => f.id === docId);
    const generation = this.sessionGeneration;
    if (exists) {
      try {
        const result = await apiClient.removeFavorite(docId);
        if (!result.success) throw new Error('服务端未确认取消收藏');
      } catch (e: any) {
        if (!isOfflineOrUnavailableError(e)) throw e;
      }
      if (generation !== this.sessionGeneration || this.activeWorkspaceId !== doc.workspaceId) return;
      this.favorites = this.favorites.filter((f) => f.id !== docId);
      doc.isFavorite = false;
    } else {
      try {
        await apiClient.addFavorite(docId);
      } catch (e: any) {
        if (!isOfflineOrUnavailableError(e)) throw e;
      }
      if (generation !== this.sessionGeneration || this.activeWorkspaceId !== doc.workspaceId) return;
      this.favorites.push(doc);
      doc.isFavorite = true;
    }
    this.notify();
  }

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

  public async createDocumentTag(docId: string, name: string, color: string): Promise<void> {
    const workspaceId = this.activeWorkspaceId;
    const generation = this.sessionGeneration;
    if (!workspaceId || !apiClient.getToken()) {
      const localTag = this.tags.find((tag) => tag.name === name) ?? this.createTag(name, color);
      this.attachTag(docId, localTag.id);
      return;
    }

    let tag = this.tags.find((item) => item.name === name);
    if (!tag) {
      try {
        tag = await apiClient.createTag(workspaceId, name, color);
      } catch (error) {
        if (!(error instanceof ApiRequestError) || error.status !== 409) throw error;
        tag = (await apiClient.getTags(workspaceId)).find((item) => item.name === name);
        if (!tag) throw error;
      }
    }
    if (this.sessionGeneration !== generation || this.activeWorkspaceId !== workspaceId) return;
    const createdTag = tag;
    if (!this.tags.some((item) => item.id === createdTag.id)) {
      this.tags.push(createdTag);
      this.notify();
    }
    await apiClient.attachTag(docId, createdTag.id);
    if (this.sessionGeneration !== generation || this.activeWorkspaceId !== workspaceId) return;
    const doc = this.findDoc(docId);
    if (doc && !doc.tags?.includes(createdTag.id)) {
      doc.tags = [...(doc.tags ?? []), createdTag.id];
      this.notify();
    }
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

  public applyLockEvent(
    docId: string,
    event: {
      type: string;
      lockedBy?: string;
      username?: string;
      lockedAt?: string;
      lockReason?: string | null;
    },
  ): void {
    const locked = event.type === 'DOC_LOCKED';
    this.locks[docId] = {
      docId,
      isLocked: locked,
      lockedBy: locked ? event.lockedBy || null : null,
      lockedByName: locked ? event.username || '其他成员' : null,
      lockedAt: locked ? event.lockedAt || new Date().toISOString() : null,
      lockReason: locked ? event.lockReason ?? null : null,
    };
    const node = this.findDoc(docId);
    if (node) {
      node.isLocked = locked;
      node.lockedBy = this.locks[docId].lockedBy;
      node.lockedAt = this.locks[docId].lockedAt;
      node.lockReason = this.locks[docId].lockReason;
    }
    this.notify();
  }

  public getLockState(docId: string): LockState {
    if (!this.locks[docId]) {
      const doc = this.findDoc(docId);
      this.locks[docId] = {
        docId,
        isLocked: doc?.isLocked || false,
        lockedBy: doc?.lockedBy || null,
        lockedByName: doc?.isLocked ? '协作者' : null,
        lockedAt: doc?.lockedAt ?? null,
        lockReason: doc?.lockReason ?? null,
      };
    }
    return this.locks[docId];
  }

  public async acquireLock(
    docId: string,
    _userId?: string,
    userName?: string,
    reason?: string,
  ): Promise<void> {
    const res = await apiClient.acquireLock(docId, reason);
    if (!res.isLocked || !res.lockedBy) {
      throw new Error('服务端未确认定稿锁定状态');
    }
    this.locks[docId] = {
      docId,
      isLocked: true,
      lockedBy: res.lockedBy,
      lockedByName:
        res.lockedByName || userName || apiClient.getCurrentUser()?.username || '当前用户',
      lockedAt: res.lockedAt || new Date().toISOString(),
      lockReason: res.lockReason ?? reason ?? null,
    };
    const node = this.findDoc(docId);
    if (node) {
      node.isLocked = true;
      node.lockedBy = res.lockedBy;
      node.lockedAt = this.locks[docId].lockedAt;
      node.lockReason = this.locks[docId].lockReason;
    }
    this.notify();
  }

  public async unlock(docId: string, _userId?: string): Promise<void> {
    return this.releaseLock(docId);
  }

  public async releaseLock(docId: string): Promise<void> {
    const res = await apiClient.releaseLock(docId);
    if (!res.success) throw new Error('服务端未确认解除定稿锁定');
    this.locks[docId] = {
      docId,
      isLocked: false,
      lockedBy: null,
      lockedByName: null,
      lockedAt: null,
      lockReason: null,
    };
    const node = this.findDoc(docId);
    if (node) {
      node.isLocked = false;
      node.lockedBy = null;
      node.lockedAt = null;
      node.lockReason = null;
    }
    this.notify();
  }

    public getParentDoc(docId: string): ExtendedDocNode | null {
    const current = this.findDoc(docId);
    if (!current?.parentId) return null;
    return this.findDoc(current.parentId);
  }

    public getVersions(docId: string): DocumentVersionDetail[] {
    return this.versions[docId] || [];
  }

  public async loadVersions(docId: string): Promise<DocumentVersionDetail[]> {
    const generation = this.sessionGeneration;
    const previous = this.versions[docId];
    try {
      const summaries = await apiClient.getVersions(docId);
      if (generation !== this.sessionGeneration || previous !== this.versions[docId]) {
        return this.versions[docId] || [];
      }
      const existingMap = new Map((this.versions[docId] || []).map((v) => [v.id, v]));
      const details = summaries.map((summary) => ({
        ...summary,
        contentAst: existingMap.get(summary.id)?.contentAst || {},
        contentMd: existingMap.get(summary.id)?.contentMd || '',
      }));
      this.versions[docId] = details;
      this.notify();
      return details;
    } catch (err) {
      if (isOfflineOrUnavailableError(err)) {
        return this.versions[docId] || [];
      }
      throw err;
    }
  }

  public async loadVersionDetail(docId: string, versionId: string): Promise<DocumentVersionDetail> {
    const localMatch = (this.versions[docId] || []).find((v) => v.id === versionId);
    try {
      return await apiClient.getVersionDetail(docId, versionId);
    } catch (err) {
      if (localMatch && isOfflineOrUnavailableError(err)) {
        return localMatch;
      }
      throw err;
    }
  }

  public registerDocumentSaveBarrier(docId: string, waitForSave: () => Promise<void>): () => void {
    this.documentSaveBarriers.set(docId, waitForSave);
    return () => {
      if (this.documentSaveBarriers.get(docId) === waitForSave) this.documentSaveBarriers.delete(docId);
    };
  }

  public async createVersion(docId: string, changeNote: string): Promise<DocumentVersionDetail> {
    const generation = this.sessionGeneration;
    await this.documentSaveBarriers.get(docId)?.();
    if (generation !== this.sessionGeneration) throw new Error('会话已切换，请重新打开文稿。');
    let item: DocumentVersionDetail;
    try {
      const summary = await apiClient.createVersion(docId, changeNote);
      item = { ...summary, contentAst: {}, contentMd: '' };
    } catch (err) {
      if (isOfflineOrUnavailableError(err)) {
        const list = this.versions[docId] || [];
        const maxNum = list.reduce((acc, v) => Math.max(acc, v.versionNum), 0);
        const user = apiClient.getCurrentUser();
        const doc = this.findDoc(docId);
        item = {
          id: `ver-local-${Date.now()}`,
          docId,
          versionNum: maxNum + 1,
          title: doc?.title || '无标题文稿',
          changeNote,
          authorId: user?.id || 'user-current',
          authorName: user?.username || '体验用户',
          createdAt: new Date().toISOString(),
          contentAst: {},
          contentMd: doc?.contentMd || '',
        };
      } else {
        throw err;
      }
    }
    if (generation === this.sessionGeneration) {
      this.versions[docId] = [item, ...(this.versions[docId] || [])];
      this.notify();
    }
    return item;
  }

  public async restoreVersion(docId: string, versionId: string): Promise<{ newVersion: number }> {
    try {
      return await apiClient.restoreVersion(docId, versionId);
    } catch (err) {
      if (isOfflineOrUnavailableError(err)) {
        const list = this.versions[docId] || [];
        const target = list.find((v) => v.id === versionId);
        if (!target) throw err;
        const maxNum = list.reduce((acc, v) => Math.max(acc, v.versionNum), 0);
        const user = apiClient.getCurrentUser();
        const doc = this.findDoc(docId);
        const restoredItem: DocumentVersionDetail = {
          id: `ver-local-${Date.now()}`,
          docId,
          versionNum: maxNum + 1,
          title: target.title || doc?.title || '无标题文稿',
          changeNote: `恢复至 V${target.versionNum}（${target.changeNote || '里程碑快照'}）`,
          authorId: user?.id || 'user-current',
          authorName: user?.username || '体验用户',
          createdAt: new Date().toISOString(),
          contentAst: target.contentAst || {},
          contentMd: target.contentMd || '',
        };
        if (doc && typeof target.contentMd === 'string') {
          doc.contentMd = target.contentMd;
          doc.updatedAt = new Date().toISOString();
        }
        this.versions[docId] = [restoredItem, ...list];
        this.notify();
        return { newVersion: restoredItem.versionNum };
      }
      throw err;
    }
  }

    public getComments(docId: string): CommentDto[] {
    return this.comments[docId] || [];
  }

  public async loadComments(docId: string): Promise<CommentDto[]> {
    const generation = this.sessionGeneration;
    const previous = this.comments[docId];
    try {
      const list = await apiClient.getComments(docId);
      if (generation !== this.sessionGeneration || previous !== this.comments[docId]) {
        return this.comments[docId] || [];
      }
      this.comments[docId] = list;
      this.notify();
      return list;
    } catch {
      return this.comments[docId] || [];
    }
  }

  public async addComment(
    docId: string,
    content: string,
    anchorMarkId?: string | null,
  ): Promise<CommentDto> {
    const generation = this.sessionGeneration;
    let comment: CommentDto;
    try {
      comment = await apiClient.createComment(docId, content, undefined, anchorMarkId);
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (
        msg.includes('fetch') ||
        msg.includes('Failed to fetch') ||
        msg.includes('Network') ||
        err?.cause?.code === 'ECONNREFUSED'
      ) {
        comment = {
          id: anchorMarkId || `local-comment-${Date.now()}`,
          docId,
          parentId: null,
          anchorMarkId: anchorMarkId || null,
          content,
          isResolved: false,
          authorId: apiClient.getCurrentUser()?.id || 'local-user',
          authorName: apiClient.getCurrentUser()?.username || '本地用户',
          authorAvatar: null,
          replies: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      } else {
        throw err;
      }
    }
    if (generation === this.sessionGeneration) {
      this.comments[docId] = [...(this.comments[docId] || []), comment];
      this.notify();
    }
    return comment;
  }

  public async addReply(docId: string, parentId: string, content: string): Promise<CommentDto> {
    const generation = this.sessionGeneration;
    const reply = await apiClient.createComment(docId, content, parentId);
    if (generation === this.sessionGeneration) {
      const parent = (this.comments[docId] || []).find((item) => item.id === parentId);
      if (parent) parent.replies = [...(parent.replies || []), reply];
      this.notify();
    }
    return reply;
  }

  public async toggleResolveComment(docId: string, commentId: string): Promise<void> {
    const comment = (this.comments[docId] || []).find((item) => item.id === commentId);
    if (!comment) throw new Error('评论不存在，请刷新后重试');
    const generation = this.sessionGeneration;
    const updated = await apiClient.resolveComment(commentId, !comment.isResolved);
    if (generation === this.sessionGeneration) {
      comment.isResolved = updated.isResolved;
      comment.updatedAt = updated.updatedAt;
      this.notify();
    }
  }

  public async deleteComment(docId: string, commentId: string): Promise<void> {
    const generation = this.sessionGeneration;
    const result = await apiClient.deleteComment(commentId);
    if (!result.success) throw new Error('服务端未确认删除');
    if (generation === this.sessionGeneration) {
      this.comments[docId] = (this.comments[docId] || []).filter((item) => item.id !== commentId);
      this.notify();
    }
  }

    public getShares(docId: string): DocShareItem[] {
    return this.shares[docId] || [];
  }

  public async loadShares(docId: string): Promise<DocShareItem[]> {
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
    return this.shares[docId] || [];
  }

  public async createShare(
    docId: string,
    permission: SharePermission,
    allowExportOrPassword?: boolean | string,
    passwordOrExpires?: string | number | null,
    expiresInDays?: number | null,
    disableCopy?: boolean,
  ): Promise<DocShareItem> {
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

    const generation = this.sessionGeneration;
    const result = await apiClient.createShare(docId, {
      permission,
      password,
      expiresInDays: expiresDays,
      allowExport,
      ...(disableCopy !== undefined ? { disableCopy } : {}),
    });
    const item: DocShareItem = { ...result };
    if (generation === this.sessionGeneration) {
      this.shares[docId] = [...(this.shares[docId] || []), item];
      this.notify();
    }

    return item;
  }

  public async revokeShare(docIdOrShareId: string, shareId?: string): Promise<void> {
    const targetShareId = shareId || docIdOrShareId;
    const generation = this.sessionGeneration;
    const result = await apiClient.deleteShare(targetShareId);
    if (!result.success) throw new Error('服务端未确认撤销分享');
    if (generation !== this.sessionGeneration) return;
    for (const docId of Object.keys(this.shares)) {
      this.shares[docId] = this.shares[docId].filter((s) => s.id !== targetShareId);
    }
    this.notify();
  }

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
      if (isOfflineOrUnavailableError(err)) {
        const fallbackMember: WorkspaceMemberDto = {
          id: `mem-${Date.now()}`,
          userId: `user-${Date.now()}`,
          email,
          username: email.split('@')[0],
          avatarUrl: '/avatars/blue.svg',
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
      if (!isOfflineOrUnavailableError(e)) {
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
      if (!isOfflineOrUnavailableError(e)) {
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
