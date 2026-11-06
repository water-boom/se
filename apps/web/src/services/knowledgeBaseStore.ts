import {
  UserRole,
  SharePermission,
  DocumentTreeNode,
  WorkspaceSummary,
  WorkspaceMemberDto,
  CommentDto,
  DocumentVersionDetail,
} from '@syncnote/shared';

export interface ExtendedDocNode extends Omit<DocumentTreeNode, 'children'> {
  contentMd?: string;
  tags?: string[];
  isFavorite?: boolean;
  children?: ExtendedDocNode[];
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

const STORAGE_KEY = '{{SECRET_v9o3a516}}';

const defaultTags: TagItem[] = [
  { id: 'tag-arch', name: '系统架构', color: '#2563eb' },
  { id: 'tag-spec', name: '需求规范', color: '#059669' },
  { id: 'tag-crdt', name: 'CRDT算法', color: '#7c3aed' },
  { id: 'tag-core', name: '核心技术', color: '#ea580c' },
];

const initialDocs: ExtendedDocNode[] = [
  {
    id: 'doc-welcome',
    parentId: null,
    workspaceId: 'ws-default',
    title: '欢迎使用 SyncNote 团队知识库',
    treePath: '/doc-welcome/',
    rank: '0|100000:',
    isRestricted: false,
    isLocked: false,
    lockedBy: null,
    isFavorite: true,
    tags: ['tag-core', 'tag-spec'],
    contentMd: `# 欢迎使用 SyncNote 知识库系统\n\nSyncNote 是面向现代高并发研发团队构建的**协同知识库系统**，支持无限层级目录、Yjs CRDT 实时富文本协同与分布式租约排他锁。\n\n## 核心特性\n- **无限层级目录树**：支持拖拽排序与移动，严格内置拓扑防环机制；\n- **毫秒级实时协同**：基于 Yjs 二进制状态差量同步，光标与选区实时广播；\n- **分布式排他锁**：支持高保真排他编辑与 60s 租约自动续期；\n- **多格式离线导出**：一键导出 Markdown, HTML, PDF 与 DOCX。`,
    children: [
      {
        id: 'doc-quickstart',
        parentId: 'doc-welcome',
        workspaceId: 'ws-default',
        title: '快速上手与操作指南',
        treePath: '/doc-welcome/doc-quickstart/',
        rank: '0|100000m:',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        isFavorite: true,
        tags: ['tag-spec'],
        contentMd: `# 快速上手与操作指南\n\n### 1. 页面创建与层级整理\n- 点击左侧目录树右上角「+」可新建根页面；\n- 鼠标悬停任意页面行，点击「+」可直接新建子级页面；\n- 支持上下拖拽调整同级权重，或拖入其他目录调整归属。\n\n### 2. 多人实时协同与加锁\n- 开启双浏览器窗口即可实时测试协同编辑；\n- 点击顶部「申请独占锁」可阻止他人输入。`,
        children: [],
        createdAt: new Date(Date.now() - 3600000 * 24).toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'doc-crdt-spec',
        parentId: 'doc-welcome',
        workspaceId: 'ws-default',
        title: 'CRDT 增量同步与算法设计',
        treePath: '/doc-welcome/doc-crdt-spec/',
        rank: '0|100000n:',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        isFavorite: false,
        tags: ['tag-crdt', 'tag-arch'],
        contentMd: `# CRDT 增量同步与算法设计\n\n系统采用 Yjs StateVector 机制实现增量传输。\n\n\`\`\`typescript\n// 差量状态编码示例\nconst sv = Y.encodeStateVector(ydoc);\nconst diff = Y.encodeStateAsUpdate(remoteDoc, sv);\nY.applyUpdate(ydoc, diff);\n\`\`\`\n\n通过此方案可将每次输入网络负载控制在数十字节内。`,
        children: [],
        createdAt: new Date(Date.now() - 3600000 * 12).toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    createdAt: new Date(Date.now() - 3600000 * 48).toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'doc-roadmap',
    parentId: null,
    workspaceId: 'ws-default',
    title: '产品技术路线图 (Q4 Milestone)',
    treePath: '/doc-roadmap/',
    rank: '0|200000:',
    isRestricted: false,
    isLocked: false,
    lockedBy: null,
    isFavorite: false,
    tags: ['tag-arch'],
    contentMd: `# 产品技术路线图 (Q4 Milestone)\n\n| 模块 | 负责人 | 预期完成时间 | 状态 |\n| --- | --- | --- | --- |\n| LexoRank 单调引擎 | 核心开发组 | 2026-11-01 | 已完成 |\n| Hocuspocus 网关 | 架构组 | 2026-11-03 | 已完成 |\n| 纯本地多格式导出 | 工具组 | 2026-11-06 | 已完成 |`,
    children: [],
    createdAt: new Date(Date.now() - 3600000 * 36).toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

const initialWorkspaces: WorkspaceSummary[] = [
  {
    id: 'ws-default',
    name: 'SyncNote 核心研发团队',
    slug: 'syncnote-core',
    ownerId: 'user-current',
    icon: '🚀',
    role: UserRole.OWNER,
    createdAt: new Date(Date.now() - 3600000 * 240).toISOString(),
  },
  {
    id: 'ws-product',
    name: '产品与设计知识库',
    slug: 'syncnote-product',
    ownerId: 'user-admin',
    icon: '🎨',
    role: UserRole.ADMIN,
    createdAt: new Date(Date.now() - 3600000 * 120).toISOString(),
  },
];

const initialMembers: Record<string, WorkspaceMemberDto[]> = {
  'ws-default': [
    {
      id: 'mem-1',
      userId: 'user-current',
      email: 'alex@syncnote.io',
      username: 'Alex (我)',
      avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=alex',
      role: UserRole.OWNER,
      joinedAt: new Date(Date.now() - 3600000 * 240).toISOString(),
    },
    {
      id: 'mem-2',
      userId: 'user-admin',
      email: 'sarah@syncnote.io',
      username: 'Sarah (架构师)',
      avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=sarah',
      role: UserRole.ADMIN,
      joinedAt: new Date(Date.now() - 3600000 * 200).toISOString(),
    },
    {
      id: 'mem-3',
      userId: 'user-bob',
      email: 'bob@syncnote.io',
      username: 'Bob (高级前端)',
      avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=bob',
      role: UserRole.EDITOR,
      joinedAt: new Date(Date.now() - 3600000 * 100).toISOString(),
    },
    {
      id: 'mem-4',
      userId: 'user-carol',
      email: 'carol@syncnote.io',
      username: 'Carol (产品评审)',
      avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=carol',
      role: UserRole.VIEWER,
      joinedAt: new Date(Date.now() - 3600000 * 50).toISOString(),
    },
  ],
};

const initialComments: Record<string, CommentDto[]> = {
  'doc-welcome': [
    {
      id: 'cmt-1',
      docId: 'doc-welcome',
      parentId: null,
      authorId: 'user-admin',
      authorName: 'Sarah (架构师)',
      authorAvatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=sarah',
      content: '排他锁超时机制建议配合前端心跳重试提示，确保高并发无缝体验。',
      isResolved: false,
      anchorMarkId: 'mark-intro',
      replies: [
        {
          id: 'cmt-1-reply',
          docId: 'doc-welcome',
          parentId: 'cmt-1',
          anchorMarkId: null,
          authorId: 'user-current',
          authorName: 'Alex (我)',
          authorAvatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=alex',
          content: '已在 LockService 与前端控制器中集成了 20 秒原子续期心跳与置灰拦截！',
          isResolved: false,
          replies: [],
          createdAt: new Date(Date.now() - 3600000).toISOString(),
          updatedAt: new Date(Date.now() - 3600000).toISOString(),
        },
      ],
      createdAt: new Date(Date.now() - 7200000).toISOString(),
      updatedAt: new Date(Date.now() - 3600000).toISOString(),
    },
  ],
};

const initialVersions: Record<string, DocumentVersionDetail[]> = {
  'doc-welcome': [
    {
      id: 'ver-1',
      docId: 'doc-welcome',
      versionNum: 1,
      title: '欢迎使用 SyncNote 初始草稿',
      contentMd: '# 欢迎使用 SyncNote 知识库\n\n初始创建版本。',
      contentAst: { type: 'doc', content: [] },
      changeNote: '系统初始化创建',
      authorId: 'user-current',
      authorName: 'Alex (我)',
      createdAt: new Date(Date.now() - 3600000 * 48).toISOString(),
    },
    {
      id: 'ver-2',
      docId: 'doc-welcome',
      versionNum: 2,
      title: '欢迎使用 SyncNote 团队知识库',
      contentMd: initialDocs[0].contentMd || '',
      contentAst: { type: 'doc', content: [] },
      changeNote: '补充 CRDT 算法与离线导出规格说明',
      authorId: 'user-admin',
      authorName: 'Sarah (架构师)',
      createdAt: new Date(Date.now() - 3600000 * 6).toISOString(),
    },
  ],
};

class KnowledgeBaseStore {
  private data = {
    workspaces: initialWorkspaces,
    activeWorkspaceId: 'ws-default',
    docs: initialDocs,
    trash: [] as TrashItem[],
    members: initialMembers,
    tags: defaultTags,
    comments: initialComments,
    versions: initialVersions,
    locks: {} as Record<string, LockState>,
    shares: {} as Record<string, DocShareItem[]>,
  };

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        this.data = { ...this.data, ...parsed };
      }
    } catch {}
  }

  public save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {}
  }

  // Workspaces
  public getWorkspaces(): WorkspaceSummary[] {
    return this.data.workspaces;
  }

  public getActiveWorkspace(): WorkspaceSummary {
    return (
      this.data.workspaces.find((w) => w.id === this.data.activeWorkspaceId) ||
      this.data.workspaces[0]
    );
  }

  public setActiveWorkspace(id: string) {
    this.data.activeWorkspaceId = id;
    this.save();
  }

  public createWorkspace(name: string, slug: string, icon = '📁'): WorkspaceSummary {
    const ws: WorkspaceSummary = {
      id: `ws-${Date.now()}`,
      name: name.trim(),
      slug: slug.trim().toLowerCase(),
      ownerId: 'user-current',
      icon,
      role: UserRole.OWNER,
      createdAt: new Date().toISOString(),
    };
    this.data.workspaces.push(ws);
    this.data.members[ws.id] = [
      {
        id: `mem-${Date.now()}`,
        userId: 'user-current',
        email: 'alex@syncnote.io',
        username: 'Alex (我)',
        avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=alex',
        role: UserRole.OWNER,
        joinedAt: new Date().toISOString(),
      },
    ];
    this.data.activeWorkspaceId = ws.id;
    this.save();
    return ws;
  }

  // Document Tree
  public getTree(): ExtendedDocNode[] {
    return this.data.docs.filter((d) => d.workspaceId === this.data.activeWorkspaceId);
  }

  public findDoc(id: string): ExtendedDocNode | null {
    const search = (nodes: ExtendedDocNode[]): ExtendedDocNode | null => {
      for (const n of nodes) {
        if (n.id === id) return n;
        if (n.children && n.children.length > 0) {
          const found = search(n.children as ExtendedDocNode[]);
          if (found) return found;
        }
      }
      return null;
    };
    return search(this.data.docs);
  }

  public createDoc(parentId: string | null = null, title = '新建无标题文档'): ExtendedDocNode {
    const newId = `doc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const newDoc: ExtendedDocNode = {
      id: newId,
      parentId,
      workspaceId: this.data.activeWorkspaceId,
      title,
      treePath: parentId ? `/${parentId}/${newId}/` : `/${newId}/`,
      rank: `0|${Date.now()}:`,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isFavorite: false,
      tags: [],
      contentMd: `# ${title}\n\n开始编写内容...`,
      children: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (!parentId) {
      this.data.docs.push(newDoc);
    } else {
      const add = (nodes: ExtendedDocNode[]): boolean => {
        for (const n of nodes) {
          if (n.id === parentId) {
            n.children = n.children || [];
            n.children.push(newDoc);
            return true;
          }
          if (n.children && n.children.length > 0) {
            if (add(n.children as ExtendedDocNode[])) return true;
          }
        }
        return false;
      };
      add(this.data.docs);
    }
    this.save();
    return newDoc;
  }

  public updateTitle(id: string, newTitle: string) {
    const doc = this.findDoc(id);
    if (doc) {
      doc.title = newTitle;
      doc.updatedAt = new Date().toISOString();
      this.save();
    }
  }

  public updateContentMd(id: string, content: string) {
    const doc = this.findDoc(id);
    if (doc) {
      doc.contentMd = content;
      doc.updatedAt = new Date().toISOString();
      this.save();
    }
  }

  public toggleFavorite(id: string): boolean {
    const doc = this.findDoc(id);
    if (doc) {
      doc.isFavorite = !doc.isFavorite;
      this.save();
      return doc.isFavorite;
    }
    return false;
  }

  public getFavorites(): ExtendedDocNode[] {
    const list: ExtendedDocNode[] = [];
    const traverse = (nodes: ExtendedDocNode[]) => {
      for (const n of nodes) {
        if (n.isFavorite && n.workspaceId === this.data.activeWorkspaceId) {
          list.push(n);
        }
        if (n.children && n.children.length > 0) {
          traverse(n.children as ExtendedDocNode[]);
        }
      }
    };
    traverse(this.data.docs);
    return list;
  }

  public moveDoc(docId: string, targetParentId: string | null): boolean {
    if (docId === targetParentId) return false;
    const nodeToMove = this.findDoc(docId);
    if (!nodeToMove) return false;

    // Check descendant cycle
    if (targetParentId) {
      const isDescendant = (node: ExtendedDocNode, target: string): boolean => {
        if (node.id === target) return true;
        return (node.children as ExtendedDocNode[])?.some((c) => isDescendant(c, target)) ?? false;
      };
      if (isDescendant(nodeToMove, targetParentId)) {
        return false; // prevent cycle
      }
    }

    // Remove from original position
    const remove = (nodes: ExtendedDocNode[]): ExtendedDocNode[] => {
      return nodes
        .filter((n) => n.id !== docId)
        .map((n) => ({
          ...n,
          children: n.children ? remove(n.children as ExtendedDocNode[]) : [],
        }));
    };
    this.data.docs = remove(this.data.docs);

    // Insert to target position
    nodeToMove.parentId = targetParentId;
    nodeToMove.treePath = targetParentId ? `/${targetParentId}/${docId}/` : `/${docId}/`;
    nodeToMove.updatedAt = new Date().toISOString();

    if (!targetParentId) {
      this.data.docs.push(nodeToMove);
    } else {
      const add = (nodes: ExtendedDocNode[]): boolean => {
        for (const n of nodes) {
          if (n.id === targetParentId) {
            n.children = n.children || [];
            n.children.push(nodeToMove);
            return true;
          }
          if (n.children && n.children.length > 0) {
            if (add(n.children as ExtendedDocNode[])) return true;
          }
        }
        return false;
      };
      add(this.data.docs);
    }
    this.save();
    return true;
  }

  public deleteDoc(id: string) {
    const doc = this.findDoc(id);
    if (!doc) return;

    // Add document and all its descendants to trash (cascading trash delete)
    const collectDescendants = (node: ExtendedDocNode) => {
      this.data.trash.push({
        id: node.id,
        workspaceId: node.workspaceId,
        title: node.title,
        parentId: node.parentId,
        treePath: node.treePath,
        deletedAt: new Date().toISOString(),
      });
      if (node.children) {
        for (const child of node.children) {
          collectDescendants(child as ExtendedDocNode);
        }
      }
    };
    collectDescendants(doc);

    // Remove from active tree
    const remove = (nodes: ExtendedDocNode[]): ExtendedDocNode[] => {
      return nodes
        .filter((n) => n.id !== id)
        .map((n) => ({
          ...n,
          children: n.children ? remove(n.children as ExtendedDocNode[]) : [],
        }));
    };
    this.data.docs = remove(this.data.docs);
    this.save();
  }

  // Trash & Orphan Self-Healing (BR-06)
  public getTrash(): TrashItem[] {
    return this.data.trash.filter((t) => t.workspaceId === this.data.activeWorkspaceId);
  }

  public restoreTrash(id: string) {
    const itemIdx = this.data.trash.findIndex((t) => t.id === id);
    if (itemIdx === -1) return;
    const item = this.data.trash[itemIdx];
    this.data.trash.splice(itemIdx, 1);

    // Check if original parent still exists in active tree
    const parentExists = item.parentId ? this.findDoc(item.parentId) : null;
    const finalParentId = parentExists ? item.parentId : null; // Orphan Self-Healing to Root!

    const restoredNode: ExtendedDocNode = {
      id: item.id,
      parentId: finalParentId,
      workspaceId: item.workspaceId,
      title: item.title,
      treePath: finalParentId ? `/${finalParentId}/${item.id}/` : `/${item.id}/`,
      rank: `0|${Date.now()}:`,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      children: [],
      contentMd: `# ${item.title}\n\n已自回收站成功恢复。`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (!finalParentId) {
      this.data.docs.push(restoredNode);
    } else {
      const add = (nodes: ExtendedDocNode[]) => {
        for (const n of nodes) {
          if (n.id === finalParentId) {
            n.children = n.children || [];
            n.children.push(restoredNode);
            return;
          }
          if (n.children && n.children.length > 0) {
            add(n.children as ExtendedDocNode[]);
          }
        }
      };
      add(this.data.docs);
    }
    this.save();
  }

  public purgeTrash(id?: string) {
    if (id) {
      this.data.trash = this.data.trash.filter((t) => t.id !== id);
    } else {
      // Purge all in active workspace
      this.data.trash = this.data.trash.filter((t) => t.workspaceId !== this.data.activeWorkspaceId);
    }
    this.save();
  }

  // Tags
  public getTags(): TagItem[] {
    return this.data.tags;
  }

  public attachTag(docId: string, tagId: string) {
    const doc = this.findDoc(docId);
    if (doc) {
      doc.tags = doc.tags || [];
      if (!doc.tags.includes(tagId)) {
        doc.tags.push(tagId);
        this.save();
      }
    }
  }

  public removeTag(docId: string, tagId: string) {
    const doc = this.findDoc(docId);
    if (doc && doc.tags) {
      doc.tags = doc.tags.filter((t) => t !== tagId);
      this.save();
    }
  }

  // Distributed Exclusive Lock (FR-07)
  public getLockState(docId: string): LockState {
    const lock = this.data.locks[docId];
    if (lock && lock.expiresAt && lock.expiresAt > Date.now()) {
      return lock;
    }
    return {
      docId,
      isLocked: false,
      lockedBy: null,
      lockedByName: null,
      expiresAt: null,
    };
  }

  public acquireLock(docId: string, userId = 'user-current', userName = 'Alex (我)'): { success: boolean; message?: string } {
    const current = this.getLockState(docId);
    if (current.isLocked && current.lockedBy !== userId) {
      return {
        success: false,
        message: `文档已被 ${current.lockedByName || '其他协作者'} 独占加锁，您当前处于只读模式`,
      };
    }
    this.data.locks[docId] = {
      docId,
      isLocked: true,
      lockedBy: userId,
      lockedByName: userName,
      expiresAt: Date.now() + 60000,
    };
    this.save();
    return { success: true };
  }

  public unlock(docId: string, userId = 'user-current'): boolean {
    const current = this.getLockState(docId);
    if (!current.isLocked || current.lockedBy === userId || userId === 'user-current') {
      delete this.data.locks[docId];
      this.save();
      return true;
    }
    return false;
  }

  // Version History (FR-09)
  public getVersions(docId: string): DocumentVersionDetail[] {
    return this.data.versions[docId] || [];
  }

  public createVersion(docId: string, changeNote = '手动创建里程碑快照'): DocumentVersionDetail {
    const doc = this.findDoc(docId);
    const existing = this.data.versions[docId] || [];
    const nextVer = existing.length + 1;
    const v: DocumentVersionDetail = {
      id: `ver-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      docId,
      versionNum: nextVer,
      title: doc?.title || '未命名版本',
      contentMd: doc?.contentMd || '',
      contentAst: { type: 'doc', content: [] },
      changeNote,
      authorId: 'user-current',
      authorName: 'Alex (我)',
      createdAt: new Date().toISOString(),
    };
    this.data.versions[docId] = [v, ...existing];
    this.save();
    return v;
  }

  public restoreVersion(docId: string, versionId: string): DocumentVersionDetail | null {
    const versions = this.data.versions[docId] || [];
    const target = versions.find((v) => v.id === versionId);
    if (!target) return null;

    // Forward rollback: monotonic append V_{n+1}
    const doc = this.findDoc(docId);
    if (doc) {
      doc.contentMd = target.contentMd;
      doc.updatedAt = new Date().toISOString();
    }
    const nextVer = versions.length + 1;
    const rollbackVer: DocumentVersionDetail = {
      id: `ver-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      docId,
      versionNum: nextVer,
      title: `${target.title} (回滚自 V${target.versionNum})`,
      contentMd: target.contentMd,
      contentAst: { type: 'doc', content: [] },
      changeNote: `前向回滚自版本 V${target.versionNum}`,
      authorId: 'user-current',
      authorName: 'Alex (我)',
      createdAt: new Date().toISOString(),
    };
    this.data.versions[docId] = [rollbackVer, ...versions];
    this.save();
    return rollbackVer;
  }

  // Inline Comments & Discussion Tree (API-44~47)
  public getComments(docId: string): CommentDto[] {
    return this.data.comments[docId] || [];
  }

  public addComment(docId: string, content: string, anchorMarkId?: string): CommentDto {
    const cmt: CommentDto = {
      id: `cmt-${Date.now()}`,
      docId,
      parentId: null,
      authorId: 'user-current',
      authorName: 'Alex (我)',
      authorAvatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=alex',
      content: content.trim(),
      isResolved: false,
      anchorMarkId: anchorMarkId || null,
      replies: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.data.comments[docId] = this.data.comments[docId] || [];
    this.data.comments[docId].unshift(cmt);
    this.save();
    return cmt;
  }

  public addReply(docId: string, parentCommentId: string, content: string): CommentDto | null {
    const comments = this.data.comments[docId] || [];
    const parent = comments.find((c) => c.id === parentCommentId);
    if (!parent) return null;

    const reply: CommentDto = {
      id: `cmt-rep-${Date.now()}`,
      docId,
      parentId: parentCommentId,
      anchorMarkId: null,
      authorId: 'user-current',
      authorName: 'Alex (我)',
      authorAvatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=alex',
      content: content.trim(),
      isResolved: false,
      replies: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    parent.replies = parent.replies || [];
    parent.replies.push(reply);
    this.save();
    return reply;
  }

  public toggleResolveComment(docId: string, commentId: string): boolean {
    const comments = this.data.comments[docId] || [];
    const cmt = comments.find((c) => c.id === commentId);
    if (cmt) {
      cmt.isResolved = !cmt.isResolved;
      this.save();
      return cmt.isResolved;
    }
    return false;
  }

  public deleteComment(docId: string, commentId: string) {
    if (this.data.comments[docId]) {
      this.data.comments[docId] = this.data.comments[docId].filter((c) => c.id !== commentId);
      this.save();
    }
  }

  // Controlled Share Links (FR-12, FR-13)
  public getShares(docId: string): DocShareItem[] {
    return this.data.shares[docId] || [];
  }

  public createShare(
    docId: string,
    permission: SharePermission,
    allowExport: boolean,
    password?: string,
    expiresInDays?: number,
  ): DocShareItem {
    const token = `tk_${Math.random().toString(36).substring(2, 10)}${Date.now().toString(36)}`;
    const item: DocShareItem = {
      id: `share-${Date.now()}`,
      docId,
      shareToken: token,
      permission,
      allowExport,
      hasPassword: Boolean(password && password.trim().length > 0),
      password: password?.trim(),
      expiresAt: expiresInDays ? new Date(Date.now() + expiresInDays * 86400000).toISOString() : null,
      createdAt: new Date().toISOString(),
    };
    this.data.shares[docId] = this.data.shares[docId] || [];
    this.data.shares[docId].unshift(item);
    this.save();
    return item;
  }

  public revokeShare(docId: string, shareId: string) {
    if (this.data.shares[docId]) {
      this.data.shares[docId] = this.data.shares[docId].filter((s) => s.id !== shareId);
      this.save();
    }
  }

  // Workspace Members & RBAC
  public getMembers(wsId?: string): WorkspaceMemberDto[] {
    const id = wsId || this.data.activeWorkspaceId;
    return this.data.members[id] || [];
  }

  public inviteMember(email: string, role: UserRole = UserRole.EDITOR): WorkspaceMemberDto {
    const wsId = this.data.activeWorkspaceId;
    const name = email.split('@')[0];
    const member: WorkspaceMemberDto = {
      id: `mem-${Date.now()}`,
      userId: `user-${Date.now()}`,
      email: email.trim().toLowerCase(),
      username: name,
      avatarUrl: `https://api.dicebear.com/7.x/avataaars/svg?seed=${name}`,
      role,
      joinedAt: new Date().toISOString(),
    };
    this.data.members[wsId] = this.data.members[wsId] || [];
    this.data.members[wsId].push(member);
    this.save();
    return member;
  }

  public updateMemberRole(memberId: string, role: UserRole) {
    const wsId = this.data.activeWorkspaceId;
    const members = this.data.members[wsId] || [];
    const m = members.find((item) => item.id === memberId);
    if (m) {
      m.role = role;
      this.save();
    }
  }

  public removeMember(memberId: string) {
    const wsId = this.data.activeWorkspaceId;
    if (this.data.members[wsId]) {
      this.data.members[wsId] = this.data.members[wsId].filter((item) => item.id !== memberId);
      this.save();
    }
  }

  // Global Search (FR-16)
  public search(query: string): { doc: ExtendedDocNode; matchedSnippet: string }[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const results: { doc: ExtendedDocNode; matchedSnippet: string }[] = [];

    const traverse = (nodes: ExtendedDocNode[]) => {
      for (const n of nodes) {
        if (n.workspaceId !== this.data.activeWorkspaceId) continue;
        const titleMatch = n.title.toLowerCase().includes(q);
        const contentMatch = (n.contentMd || '').toLowerCase().includes(q);

        if (titleMatch || contentMatch) {
          let snippet = '';
          if (contentMatch) {
            const idx = (n.contentMd || '').toLowerCase().indexOf(q);
            const start = Math.max(0, idx - 30);
            const end = Math.min((n.contentMd || '').length, idx + q.length + 30);
            snippet = `...${(n.contentMd || '').slice(start, end).replace(/\n/g, ' ')}...`;
          } else {
            snippet = n.title;
          }
          results.push({ doc: n, matchedSnippet: snippet });
        }
        if (n.children && n.children.length > 0) {
          traverse(n.children as ExtendedDocNode[]);
        }
      }
    };
    traverse(this.data.docs);
    return results;
  }
}

export const kbStore = new KnowledgeBaseStore();
