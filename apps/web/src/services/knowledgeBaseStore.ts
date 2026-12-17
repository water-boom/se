import {
  UserRole,
  DocPermission,
  SharePermission,
  WorkspaceSummary,
  WorkspaceMemberDto,
  CommentDto,
  DocumentVersionDetail,
  AuditLogDto,
  FavoriteItemDto,
  astToMarkdown,
  generateRankBetween,
  WorkspaceStorageStatsDto,
  AttachmentDto,
  AclItemDto,
  UpdateDocumentMetaDto,
  WorkspaceAttachmentQueryDto,
  normalizeDocPermission,
} from '@syncnote/shared';
import { apiClient, ApiRequestError } from './apiClient';
import { isDemoEnabled } from '../config/demo';
import { isUnavailableRouteError, type WorkspaceLoadResult } from './workspaceNavigation';
import { clearAttachmentUrlCache } from './attachmentUrlCache';
import { createDemoTree, createDemoWorkspace, DEFAULT_DEMO_TAGS } from './demoSeed';
import {
  collectAllDocsFromTree,
  findDocInTree,
  findDocsByIdsInTree,
  getAdjacentDocsInTree,
  getBreadcrumbTrailFromTree,
  mapRawDocNodes,
  removeDocFromTree,
  syncLocksToTree,
} from './store/treeHelpers';
import {
  loadUserCacheFromStorage,
  saveUserCacheToStorage,
} from './store/persistenceStorage';

import type { BreadcrumbItem, DocShareItem, ExtendedDocNode, LockState, TagItem, TrashItem } from './store/models';
export type { BreadcrumbItem, DocShareItem, ExtendedDocNode, LockState, TagItem, TrashItem } from './store/models';

export interface CreateDocOptions {
  initialAst?: Record<string, any>;
  icon?: string | null;
  cover?: string | null;
  contentMd?: string;
}

type DocNodeWithAst = ExtendedDocNode & { contentAst?: Record<string, any> };

interface DemoDocEnrichment {
  contentAst: Record<string, any>;
  contentMd: string;
  isLocked?: boolean;
  lockReason?: string;
  reviewDaysAhead?: number;
}

function buildDemoAstText(text: string, marks?: Array<{ type: string }>) {
  return marks ? { type: 'text', text, marks } : { type: 'text', text };
}

function buildDemoParagraph(
  parts: Array<string | { text: string; marks?: Array<{ type: string }> }>,
) {
  return {
    type: 'paragraph',
    content: parts.map((p) =>
      typeof p === 'string' ? buildDemoAstText(p) : buildDemoAstText(p.text, p.marks),
    ),
  };
}

function buildDemoHeading(level: 2 | 3, text: string) {
  return {
    type: 'heading',
    attrs: { level },
    content: [buildDemoAstText(text)],
  };
}

function buildDemoTable(headers: string[], rows: string[][]) {
  return {
    type: 'table',
    content: [
      {
        type: 'tableRow',
        content: headers.map((h) => ({
          type: 'tableHeader',
          content: [buildDemoParagraph([h])],
        })),
      },
      ...rows.map((row) => ({
        type: 'tableRow',
        content: row.map((cell) => ({
          type: 'tableCell',
          content: [buildDemoParagraph([cell])],
        })),
      })),
    ],
  };
}

function buildDemoEnrichments(): Record<string, DemoDocEnrichment> {
  return {
    'doc-welcome': {
      contentAst: {
        type: 'doc',
        content: [
          {
            type: 'callout',
            attrs: { type: 'info', icon: '💡' },
            content: [
              buildDemoParagraph([
                { text: 'Noter 协作工坊 · 离线体验模式：', marks: [{ type: 'bold' }] },
                '当前所有文档均支持富文本编辑、大纲目录跳转、本地复制与导出预览。',
              ]),
            ],
          },
          buildDemoParagraph([
            '一座经得起时间考验的团队知识库，应当如精装建筑年鉴般静谧、克制而秩序井然。Noter 将本地优先协同引擎与编辑级排版融合，让深度写作与团队评审回归文字本身。',
          ]),
          buildDemoHeading(2, '一、核心架构原则'),
          buildDemoHeading(3, '1.1 本地优先 CRDT 协同'),
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [
                  buildDemoParagraph([
                    { text: '实时协同编辑：', marks: [{ type: 'bold' }] },
                    '基于 Yjs 状态向量与 WebSocket 协同网关实现亚秒级多端状态收敛。',
                  ]),
                ],
              },
              {
                type: 'listItem',
                content: [
                  buildDemoParagraph([
                    { text: '层级知识目录：', marks: [{ type: 'bold' }] },
                    '采用无冒号 Base-36 LexoRank 排序算法，支持任意层级拖拽与成环校验。',
                  ]),
                ],
              },
              {
                type: 'listItem',
                content: [
                  buildDemoParagraph([
                    { text: '前向版本回溯：', marks: [{ type: 'bold' }] },
                    '历史版本恢复始终前向生成 V(n+1) 快照，完整保留中间审阅轨迹。',
                  ]),
                ],
              },
            ],
          },
          buildDemoHeading(3, '1.2 三层复合权限模型'),
          {
            type: 'orderedList',
            content: [
              {
                type: 'listItem',
                content: [buildDemoParagraph(['空间角色兜底（OWNER / ADMIN / EDITOR / VIEWER）'])],
              },
              {
                type: 'listItem',
                content: [buildDemoParagraph(['最近受限边界 ACL 白名单与创建者准入隔离'])],
              },
              {
                type: 'listItem',
                content: [buildDemoParagraph(['正交定稿治理锁（冻结正文、元数据与移动写入）'])],
              },
            ],
          },
          buildDemoHeading(2, '二、核心能力矩阵'),
          buildDemoTable(
            ['能力模块', '技术方案', '治理保障'],
            [
              ['协同正文', 'Tiptap v3 + Yjs', '断网草稿缓存与重连自动合并'],
              ['目录排序', 'Base-36 LexoRank', 'O(1) 插入定位与移动成环校验'],
              ['定稿治理', '独立锁态 + 复审周期', '锁定后阻断 REST 与 WS 双端写入'],
            ],
          ),
          buildDemoHeading(2, '三、2026 Q1 演进核查清单'),
          {
            type: 'taskList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: true },
                content: [buildDemoParagraph(['完成三层权限模型与 404 隐身边界统一收敛'])],
              },
              {
                type: 'taskItem',
                attrs: { checked: true },
                content: [buildDemoParagraph(['上线定稿锁定与定期知识复审（reviewAt）提醒'])],
              },
              {
                type: 'taskItem',
                attrs: { checked: false },
                content: [buildDemoParagraph(['推进离线检索索引与跨空间知识拓扑视图联调'])],
              },
            ],
          },
          {
            type: 'codeBlock',
            attrs: { language: 'typescript' },
            content: [
              buildDemoAstText(
                "// 统一权限解析入口：packages/shared/src/policy.ts\nconst perm = resolveEffectivePermission({ spaceRole, ancestors, docAcl, isLocked });\nif (!isAtLeastEdit(perm)) throw new NotFoundException();",
              ),
            ],
          },
        ],
      },
      contentMd: [
        '> [!INFO] Noter 协作工坊 · 离线体验模式：当前所有文档均支持富文本编辑、大纲目录跳转、本地复制与导出预览。',
        '',
        '一座经得起时间考验的团队知识库，应当如精装建筑年鉴般静谧、克制而秩序井然。Noter 将本地优先协同引擎与编辑级排版融合，让深度写作与团队评审回归文字本身。',
        '',
        '## 一、核心架构原则',
        '',
        '### 1.1 本地优先 CRDT 协同',
        '- **实时协同编辑**：基于 Yjs 状态向量与 WebSocket 协同网关实现亚秒级多端状态收敛。',
        '- **层级知识目录**：采用无冒号 Base-36 LexoRank 排序算法，支持任意层级拖拽与成环校验。',
        '- **前向版本回溯**：历史版本恢复始终前向生成 V(n+1) 快照，完整保留中间审阅轨迹。',
        '',
        '### 1.2 三层复合权限模型',
        '1. 空间角色兜底（OWNER / ADMIN / EDITOR / VIEWER）',
        '2. 最近受限边界 ACL 白名单与创建者准入隔离',
        '3. 正交定稿治理锁（冻结正文、元数据与移动写入）',
        '',
        '## 二、核心能力矩阵',
        '| 能力模块 | 技术方案 | 治理保障 |',
        '| --- | --- | --- |',
        '| 协同正文 | Tiptap v3 + Yjs | 断网草稿缓存与重连自动合并 |',
        '| 目录排序 | Base-36 LexoRank | O(1) 插入定位与移动成环校验 |',
        '| 定稿治理 | 独立锁态 + 复审周期 | 锁定后阻断 REST 与 WS 双端写入 |',
        '',
        '## 三、2026 Q1 演进核查清单',
        '- [x] 完成三层权限模型与 404 隐身边界统一收敛',
        '- [x] 上线定稿锁定与定期知识复审（reviewAt）提醒',
        '- [ ] 推进离线检索索引与跨空间知识拓扑视图联调',
        '',
        '```typescript',
        '// 统一权限解析入口：packages/shared/src/policy.ts',
        'const perm = resolveEffectivePermission({ spaceRole, ancestors, docAcl, isLocked });',
        'if (!isAtLeastEdit(perm)) throw new NotFoundException();',
        '```',
      ].join('\n'),
    },
    'doc-arch': {
      isLocked: true,
      lockReason: '2026 Q1 架构评审定稿基准',
      reviewDaysAhead: 30,
      contentAst: {
        type: 'doc',
        content: [
          {
            type: 'callout',
            attrs: { type: 'warning', icon: '⚠️' },
            content: [
              buildDemoParagraph([
                { text: '权威定稿基准：', marks: [{ type: 'bold' }] },
                '本文档已启用定稿治理锁定（2026 Q1 架构评审定稿基准），所有协同与接口写入均处于只读保护态。',
              ]),
            ],
          },
          buildDemoHeading(2, '一、无中心 CRDT 状态收敛'),
          buildDemoParagraph([
            '基于 Yjs 状态向量（State Vector）与 Redis Pub/Sub 跨实例事件总线，确保多节点部署下的断网重连与编辑状态最终一致性。',
          ]),
          buildDemoHeading(3, '1.1 协同鉴权与版本屏障'),
          {
            type: 'orderedList',
            content: [
              {
                type: 'listItem',
                content: [
                  buildDemoParagraph([
                    '连接握手阶段校验 JWT 与文档 ',
                    { text: 'collabRevision', marks: [{ type: 'code' }] },
                    '，防止历史恢复后的陈旧离线草稿覆盖新版本。',
                  ]),
                ],
              },
              {
                type: 'listItem',
                content: [
                  buildDemoParagraph([
                    '文档定稿期间，Hocuspocus ',
                    { text: 'onChange', marks: [{ type: 'code' }] },
                    ' 钩子即时向客户端下发 ',
                    { text: 'DOCUMENT_LOCK_REJECTED', marks: [{ type: 'code' }] },
                    ' 通知。',
                  ]),
                ],
              },
            ],
          },
          buildDemoHeading(2, '二、存储与生命周期契约'),
          buildDemoTable(
            ['层级', '持久化介质', '一致性机制'],
            [
              ['浏览器端', 'IndexedDB (y-indexeddb)', '按 collabRevision 隔离草稿分片'],
              ['协同网关', 'Yjs Memory + Redis Stream', '定期快照落盘 PostgreSQL'],
              ['附件资产', 'MinIO 对象存储', 'SHA-256 去重与引用计数归零 GC'],
            ],
          ),
          buildDemoHeading(3, '2.1 快照持久化校验'),
          {
            type: 'codeBlock',
            attrs: { language: 'typescript' },
            content: [
              buildDemoAstText(
                "// 前向版本恢复：绝不覆盖中间快照\nawait restoreVersionForward({ docId, targetVersionId, backupCurrent: true });",
              ),
            ],
          },
          {
            type: 'taskList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: true },
                content: [buildDemoParagraph(['协同网关与 REST 服务复用同一权限解析器 policy.ts'])],
              },
              {
                type: 'taskItem',
                attrs: { checked: true },
                content: [buildDemoParagraph(['定稿锁期间拒绝正文、标签、元数据与目录移动'])],
              },
            ],
          },
        ],
      },
      contentMd: [
        '> [!WARNING] 权威定稿基准：本文档已启用定稿治理锁定（2026 Q1 架构评审定稿基准），所有协同与接口写入均处于只读保护态。',
        '',
        '## 一、无中心 CRDT 状态收敛',
        '基于 Yjs 状态向量（State Vector）与 Redis Pub/Sub 跨实例事件总线，确保多节点部署下的断网重连与编辑状态最终一致性。',
        '',
        '### 1.1 协同鉴权与版本屏障',
        '1. 连接握手阶段校验 JWT 与文档 `collabRevision`，防止历史恢复后的陈旧离线草稿覆盖新版本。',
        '2. 文档定稿期间，Hocuspocus `onChange` 钩子即时向客户端下发 `DOCUMENT_LOCK_REJECTED` 通知。',
        '',
        '## 二、存储与生命周期契约',
        '| 层级 | 持久化介质 | 一致性机制 |',
        '| --- | --- | --- |',
        '| 浏览器端 | IndexedDB (y-indexeddb) | 按 collabRevision 隔离草稿分片 |',
        '| 协同网关 | Yjs Memory + Redis Stream | 定期快照落盘 PostgreSQL |',
        '| 附件资产 | MinIO 对象存储 | SHA-256 去重与引用计数归零 GC |',
        '',
        '### 2.1 快照持久化校验',
        '```typescript',
        '// 前向版本恢复：绝不覆盖中间快照',
        'await restoreVersionForward({ docId, targetVersionId, backupCurrent: true });',
        '```',
        '',
        '- [x] 协同网关与 REST 服务复用同一权限解析器 policy.ts',
        '- [x] 定稿锁期间拒绝正文、标签、元数据与目录移动',
      ].join('\n'),
    },
    'doc-guide': {
      contentAst: {
        type: 'doc',
        content: [
          {
            type: 'callout',
            attrs: { type: 'success', icon: '✅' },
            content: [
              buildDemoParagraph([
                { text: '防误触阅读模式：', marks: [{ type: 'bold' }] },
                '打开文档默认以静谧阅读态呈现，按下 ',
                { text: 'Ctrl+E', marks: [{ type: 'code' }] },
                '（Mac 为 ',
                { text: '⌘E', marks: [{ type: 'code' }] },
                '）或点击顶栏「编辑」即可随时切换写作模式。',
              ]),
            ],
          },
          buildDemoHeading(2, '一、常用排版与交互入口'),
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [
                  buildDemoParagraph([
                    '在段落行首键入 ',
                    { text: '/', marks: [{ type: 'code' }] },
                    ' 呼出排版块指令菜单，快速插入标题、表格、代码块与任务清单。',
                  ]),
                ],
              },
              {
                type: 'listItem',
                content: [
                  buildDemoParagraph([
                    '选中正文文字后，可在浮动气泡工具栏中设置格式或发起行内划词批注。',
                  ]),
                ],
              },
            ],
          },
          buildDemoHeading(3, '1.1 常用快捷键速查'),
          buildDemoTable(
            ['快捷键', '功能说明', '适用范围'],
            [
              ['Ctrl / Cmd + E', '切换阅读模式与编辑模式', '有编辑权限的文档'],
              ['Ctrl / Cmd + K', '呼出全局检索与命令面板', '全局工作台'],
              ['Ctrl / Cmd + .', '进入 / 退出专注写作模式', '编辑器视图'],
              ['Ctrl / Cmd + \\', '展开或收起左侧知识库目录', '全局工作台'],
            ],
          ),
          buildDemoHeading(2, '二、本地体验操作清单'),
          {
            type: 'taskList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: false },
                content: [buildDemoParagraph(['按 Ctrl+E 进入编辑态，试用顶部格式化工具栏与 / 斜杠菜单'])],
              },
              {
                type: 'taskItem',
                attrs: { checked: false },
                content: [buildDemoParagraph(['点击右上角「···」将当前页面复制为新页面或存为本地模板'])],
              },
            ],
          },
          {
            type: 'codeBlock',
            attrs: { language: 'markdown' },
            content: [
              buildDemoAstText(
                '# Markdown 快捷输入示例\n## 二级标题\n- [ ] 待办任务\n> 引用或 [!INFO] 提示块',
              ),
            ],
          },
        ],
      },
      contentMd: [
        '> [!SUCCESS] 防误触阅读模式：打开文档默认以静谧阅读态呈现，按下 `Ctrl+E`（Mac 为 `⌘E`）或点击顶栏「编辑」即可随时切换写作模式。',
        '',
        '## 一、常用排版与交互入口',
        '- 在段落行首键入 `/` 呼出排版块指令菜单，快速插入标题、表格、代码块与任务清单。',
        '- 选中正文文字后，可在浮动气泡工具栏中设置格式或发起行内划词批注。',
        '',
        '### 1.1 常用快捷键速查',
        '| 快捷键 | 功能说明 | 适用范围 |',
        '| --- | --- | --- |',
        '| Ctrl / Cmd + E | 切换阅读模式与编辑模式 | 有编辑权限的文档 |',
        '| Ctrl / Cmd + K | 呼出全局检索与命令面板 | 全局工作台 |',
        '| Ctrl / Cmd + . | 进入 / 退出专注写作模式 | 编辑器视图 |',
        '| Ctrl / Cmd + \\ | 展开或收起左侧知识库目录 | 全局工作台 |',
        '',
        '## 二、本地体验操作清单',
        '- [ ] 按 Ctrl+E 进入编辑态，试用顶部格式化工具栏与 / 斜杠菜单',
        '- [ ] 点击右上角「···」将当前页面复制为新页面或存为本地模板',
        '',
        '```markdown',
        '# Markdown 快捷输入示例',
        '## 二级标题',
        '- [ ] 待办任务',
        '> 引用或 [!INFO] 提示块',
        '```',
      ].join('\n'),
    },
  };
}

function isCreateDocOptions(value: unknown): value is CreateDocOptions {
  if (!value || typeof value !== 'object') return false;
  return 'initialAst' in value || 'icon' in value || 'cover' in value || 'contentMd' in value;
}

const STORAGE_KEY = 'syncnote_local_cache_v2';
const defaultTags: TagItem[] = DEFAULT_DEMO_TAGS;

function isOfflineOrUnavailableError(e: any): boolean {
  if (e instanceof TypeError && e.message?.includes('fetch')) return true;
  if (e instanceof ApiRequestError && (e.status === 501 || e.status === 502 || e.status === 503 || e.status === 504)) return true;
  if ((e as any)?.code === 'ECONNREFUSED' || (e as any)?.code === 'ENOTFOUND') return true;
  return false;
}

export class KnowledgeBaseStore {
  private storageKey: string | null = null;
  private storageUserId: string | null = null;
  private isDemoMode = false;
  private lastError: string | null = null;
  private sessionGeneration = 0;
  private initPromise: Promise<void> | null = null;
  private workspaceListLoaded = false;
  private workspaceSelectionGeneration = 0;
  private loadedWorkspaceId: string | null = null;
  private workspaceLoad: { id: string; promise: Promise<WorkspaceLoadResult> } | null = null;
  private titleUpdates = new Map<string, Promise<void>>();
  private documentSaveBarriers = new Map<string, () => Promise<void>>();
  private tree: ExtendedDocNode[] = [];
  private workspaces: WorkspaceSummary[] = [];
  private activeWorkspaceId = '';
  private favorites: ExtendedDocNode[] = [];
  private favoriteItems = new Map<string, FavoriteItemDto>();
  private trash: TrashItem[] = [];
  private tags: TagItem[] = [...defaultTags];
  private members: Record<string, WorkspaceMemberDto[]> = {};
  private comments: Record<string, CommentDto[]> = {};
  private versions: Record<string, DocumentVersionDetail[]> = {};
  private shares: Record<string, DocShareItem[]> = {};
  private locks: Record<string, LockState> = {};
  private effectivePermissions: Record<string, DocPermission> = {};
  private listeners: Set<() => void> = new Set();

  public prepareUser(userId: string): void {
    if (this.storageUserId === userId) return;
    this.sessionGeneration++;
    this.documentSaveBarriers.clear();
    clearAttachmentUrlCache();
    this.initPromise = null;
    this.workspaceListLoaded = false;
    this.loadedWorkspaceId = null;
    this.workspaceLoad = null;
    this.storageUserId = userId;
    this.isDemoMode = isDemoEnabled && userId === 'user-demo';
    this.lastError = null;
    this.storageKey = `${STORAGE_KEY}:${userId}`;
    this.tree = [];
    this.workspaces = [];
    this.activeWorkspaceId = '';
    this.favorites = [];
    this.favoriteItems.clear();
    this.trash = [];
    this.tags = [...defaultTags];
    this.members = {};
    this.comments = {};
    this.versions = {};
    this.shares = {};
    this.locks = {};
    this.effectivePermissions = {};
    this.loadFromStorage();
  }

  public suspendUser(): void {
    this.sessionGeneration++;
    this.documentSaveBarriers.clear();
    clearAttachmentUrlCache();
    this.storageUserId = null;
    this.storageKey = null;
    this.isDemoMode = false;
    this.lastError = null;
    this.initPromise = null;
    this.workspaceListLoaded = false;
    this.loadedWorkspaceId = null;
    this.workspaceLoad = null;
    this.effectivePermissions = {};
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public clearError(): void {
    if (this.lastError !== null) {
      this.lastError = null;
      this.notify();
    }
  }

  public getIsDemoMode(): boolean {
    return this.isDemoMode;
  }

  public isOnline(): boolean {
    if (this.isDemoMode || !apiClient.getToken()) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    return true;
  }

  /**
   * 仅在显式体验模式或未绑真实账号的离线单测沙箱下允许本地兜底，已登录真实会话不伪造虚假 ID/数据。
   */
  private canUseOfflineFallback(err: any): boolean {
    return (
      isOfflineOrUnavailableError(err) &&
      (this.isDemoMode || this.storageUserId === null)
    );
  }

  public setDocEffectivePermission(docId: string, permission: string | DocPermission): void {
    const normalized = normalizeDocPermission(permission);
    if (this.effectivePermissions[docId] !== normalized) {
      this.effectivePermissions[docId] = normalized;
      this.notify();
    }
  }

  public getDocEffectivePermission(docId: string): DocPermission {
    if (docId && this.effectivePermissions[docId]) {
      return this.effectivePermissions[docId];
    }
    const trashed = docId ? this.trash.find((item) => item.id === docId) : undefined;
    if (trashed?.effectivePermission) {
      return trashed.effectivePermission;
    }
    const role = this.getActiveWorkspace()?.role;
    if (role === UserRole.OWNER) return DocPermission.OWNER;
    if (role === UserRole.ADMIN) return DocPermission.ADMIN;
    if (role === UserRole.VIEWER) return DocPermission.READ;
    return DocPermission.EDIT;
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
    const parsed = loadUserCacheFromStorage(this.storageKey);
    if (!parsed) return;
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

  private saveToStorage() {
    saveUserCacheToStorage(this.storageKey, {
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
    });
  }

  public getToken(): string {
    return this.isDemoMode ? '' : apiClient.getToken();
  }

  public init({ loadActiveWorkspace = true } = {}): Promise<void> {
    if (this.initPromise) return this.initPromise;
    const generation = this.sessionGeneration;
    const task = this.initialize(generation, loadActiveWorkspace);
    this.initPromise = task;
    void task.finally(() => { if (this.initPromise === task) this.initPromise = null; });
    return task;
  }

  private async initialize(generation: number, loadActiveWorkspace: boolean): Promise<void> {
    if (this.isDemoMode) {
      this.seedDemoWorkspaceIfEmpty();
      this.workspaceListLoaded = true;
      this.loadedWorkspaceId = this.activeWorkspaceId;
      this.notify();
      return;
    }

    try {
      await apiClient.ensureAuth();
      if (generation !== this.sessionGeneration) return;

      let wsList = await apiClient.listWorkspaces();
      if (generation !== this.sessionGeneration) return;
      if (!Array.isArray(wsList)) throw new Error('无法读取工作空间列表');
      if (wsList.length === 0) {
        const defaultWs = await apiClient.createWorkspace(
          'Noter 研发工坊',
          `noter-studio-${Date.now().toString(36)}`,
        );
        if (generation !== this.sessionGeneration) return;
        wsList = [defaultWs];
      }
      this.workspaces = wsList;
      this.workspaceListLoaded = true;
      this.lastError = null;

      if (!wsList.some((w) => w.id === this.activeWorkspaceId)) {
        this.resetWorkspaceSelection(wsList[0].id);
      }

      if (loadActiveWorkspace) await this.setActiveWorkspace(this.activeWorkspaceId);
      if (generation !== this.sessionGeneration) return;
      this.notify();
    } catch (err) {
      if (generation !== this.sessionGeneration) return;
      if (isDemoEnabled && this.storageUserId === null && isOfflineOrUnavailableError(err)) {
        this.seedDemoWorkspaceIfEmpty();
        this.workspaceListLoaded = true;
        this.loadedWorkspaceId = this.activeWorkspaceId;
        this.notify();
        return;
      }
      this.lastError = err instanceof Error ? err.message : '工作空间数据同步失败';
      this.notify();
    }
  }

  private applyDemoEnrichmentsToTree(nodes: ExtendedDocNode[], forceLockDefaults: boolean): boolean {
    const enrichments = buildDemoEnrichments();
    let changed = false;
    const visit = (list: ExtendedDocNode[]) => {
      for (const node of list) {
        const spec = enrichments[node.id];
        if (spec) {
          const typedNode = node as DocNodeWithAst;
          const isAstEffectivelyEmpty =
            !typedNode.contentAst ||
            !Array.isArray(typedNode.contentAst.content) ||
            typedNode.contentAst.content.length === 0 ||
            (!node.contentMd?.trim() &&
              typedNode.contentAst.content.every(
                (child: any) =>
                  child?.type === 'paragraph' &&
                  (!Array.isArray(child.content) || child.content.length === 0),
              ));
          if (isAstEffectivelyEmpty) {
            typedNode.contentAst = spec.contentAst;
            typedNode.contentMd = spec.contentMd;
            changed = true;
          }
          if (
            spec.isLocked &&
            (forceLockDefaults || node.reviewAt === undefined)
          ) {
            const lockedAt = node.lockedAt || new Date().toISOString();
            const reviewAt =
              spec.reviewDaysAhead !== undefined
                ? new Date(Date.now() + spec.reviewDaysAhead * 24 * 60 * 60 * 1000).toISOString()
                : null;
            node.isLocked = true;
            node.lockedBy = node.lockedBy || 'user-demo';
            node.lockedAt = lockedAt;
            node.lockReason = spec.lockReason || null;
            node.reviewAt = reviewAt;
            this.locks[node.id] = {
              docId: node.id,
              isLocked: true,
              lockedBy: node.lockedBy,
              lockedByName: '体验用户',
              lockedAt,
              lockReason: node.lockReason,
              reviewAt,
            };
            changed = true;
          }
        }
        if (node.children?.length) {
          visit(node.children);
        }
      }
    };
    visit(nodes);
    return changed;
  }

  private seedDemoWorkspaceIfEmpty(): void {
    if (this.workspaces.length === 0) {
      const demoWs = createDemoWorkspace();
      this.workspaces = [demoWs];
      this.activeWorkspaceId = demoWs.id;
    }
    if (this.tree.length === 0) {
      this.tree = createDemoTree(this.activeWorkspaceId);
      this.applyDemoEnrichmentsToTree(this.tree, true);
      this.favorites = [this.tree[0]];
      this.comments['doc-welcome'] = [
        {
          id: 'comment-demo-1',
          docId: 'doc-welcome',
          parentId: null,
          anchorMarkId: null,
          content: '离线体验模式下可浏览排版规范、大纲导航与本地导出能力。',
          isResolved: false,
          authorId: 'user-demo',
          authorName: '建筑师助手',
          authorAvatar: null,
          replies: [],
          createdAt: new Date(Date.now() - 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ];
      this.members[this.activeWorkspaceId] = [
        {
          id: 'member-demo',
          userId: 'user-demo',
          email: 'demo@noter.app',
          username: '体验用户',
          avatarUrl: '/avatars/slate.svg',
          role: UserRole.OWNER,
          joinedAt: new Date().toISOString(),
        },
      ];
    } else if (this.applyDemoEnrichmentsToTree(this.tree, false)) {
      this.saveToStorage();
    }
  }

  public async refreshWorkspaceData(wsId: string, seedIfEmpty = true): Promise<WorkspaceLoadResult> {
    if (this.isDemoMode) return 'ready';
    const generation = this.sessionGeneration;
    const selection = this.workspaceSelectionGeneration;
    const isCurrent = () =>
      generation === this.sessionGeneration &&
      selection === this.workspaceSelectionGeneration &&
      this.activeWorkspaceId === wsId;
    if (!isCurrent()) return 'superseded';
    try {
      let rawTree = await apiClient.getTree(wsId);
      if (!isCurrent()) return 'superseded';
      if (Array.isArray(rawTree) && rawTree.length === 0 && seedIfEmpty &&
          this.getActiveWorkspace()?.role !== UserRole.VIEWER) {
        await apiClient.createDocument({
          workspaceId: wsId,
          title: '快速上手与操作指南',
        });
        if (!isCurrent()) return 'superseded';
        rawTree = await apiClient.getTree(wsId);
        if (!isCurrent()) return 'superseded';
      }
      if (!Array.isArray(rawTree)) throw new Error('无法读取知识目录');
      this.tree = mapRawDocNodes(rawTree as any[]);
      const initLocks = (nodes: ExtendedDocNode[]) => {
        for (const n of nodes) {
          this.locks[n.id] = n.isLocked
            ? {
                docId: n.id,
                isLocked: true,
                lockedBy: n.lockedBy,
                lockedByName: this.locks[n.id]?.lockedByName || '协作者',
                lockedAt: n.lockedAt ?? null,
                lockReason: n.lockReason ?? null,
                reviewAt: n.reviewAt ?? null,
              }
            : {
                docId: n.id,
                isLocked: false,
                lockedBy: null,
                lockedByName: null,
                lockedAt: null,
                lockReason: null,
                reviewAt: n.reviewAt ?? null,
              };
          if (n.children?.length) initLocks(n.children);
        }
      };
      initLocks(this.tree);

      const [favRes, tagRes, trashRes, memberRes] = await Promise.allSettled([
        apiClient.getFavorites(wsId),
        apiClient.getTags(wsId),
        apiClient.getTrashList(wsId),
        apiClient.listMembers(wsId),
      ]);
      if (!isCurrent()) return 'superseded';

      if (favRes.status === 'fulfilled') {
        const favMap = new Set(favRes.value.map((f) => f.docId));
        this.favoriteItems = new Map(favRes.value.map((item) => [item.docId, item]));
        const visibleNodes = new Map(findDocsByIdsInTree(this.tree, favMap).map((node) => [node.id, node]));
        this.favorites = favRes.value.flatMap((item) => {
          const node = visibleNodes.get(item.docId);
          return node ? [node] : [];
        });
        const markFavorites = (nodes: ExtendedDocNode[]) =>
          nodes.forEach((node) => {
            node.isFavorite = favMap.has(node.id);
            if (node.children) markFavorites(node.children);
          });
        markFavorites(this.tree);
      }
      if (tagRes.status === 'fulfilled' && Array.isArray(tagRes.value)) {
        this.tags = tagRes.value.map((t) => ({ id: t.id, name: t.name, color: t.color }));
      }
      if (trashRes.status === 'fulfilled') {
        this.trash = trashRes.value.map((t) => ({
          id: t.id,
          workspaceId: t.workspaceId,
          title: t.title,
          parentId: t.parentId,
          treePath: t.treePath,
          deletedAt: t.updatedAt,
        }));
      }
      if (memberRes.status === 'fulfilled') {
        this.members[wsId] = memberRes.value;
      }

      this.loadedWorkspaceId = wsId;
      this.lastError = null;
      this.notify();
      return 'ready';
    } catch (err) {
      if (!isCurrent()) return 'superseded';
      this.lastError = err instanceof Error ? err.message : '加载工作区目录失败';
      this.notify();
      return isUnavailableRouteError(err) ? 'unavailable' : 'retryable';
    }
  }

  public getWorkspaces(): WorkspaceSummary[] {
    return this.workspaces;
  }

  public hasLoadedWorkspaceList(): boolean {
    return this.workspaceListLoaded;
  }

  public hasLoadedActiveWorkspaceTree(): boolean {
    return this.workspaceListLoaded && (
      this.isDemoMode || (this.loadedWorkspaceId !== null && this.loadedWorkspaceId === this.activeWorkspaceId)
    );
  }

  public getActiveWorkspace(): WorkspaceSummary | null {
    return this.workspaces.find((w) => w.id === this.activeWorkspaceId) || this.workspaces[0] || null;
  }

  private resetWorkspaceSelection(id: string): void {
    this.workspaceSelectionGeneration += 1;
    this.activeWorkspaceId = id;
    this.loadedWorkspaceId = null;
    this.workspaceLoad = null;
    this.tree = [];
    this.favorites = [];
    this.favoriteItems.clear();
    this.trash = [];
    this.tags = [];
    this.effectivePermissions = {};
  }

  public async setActiveWorkspace(
    id: string,
    { seedIfEmpty = true, forceReload = false } = {},
  ): Promise<WorkspaceLoadResult> {
    if (!this.workspaces.some((workspace) => workspace.id === id)) return 'unavailable';

    if (this.activeWorkspaceId === id) {
      if (this.workspaceLoad?.id === id) return this.workspaceLoad.promise;
      if (this.isDemoMode || (!forceReload && this.loadedWorkspaceId === id)) return 'ready';
    }

    this.resetWorkspaceSelection(id);
    this.notify();
    const promise = this.refreshWorkspaceData(id, seedIfEmpty);
    this.workspaceLoad = { id, promise };
    try {
      return await promise;
    } finally {
      if (this.workspaceLoad?.promise === promise) this.workspaceLoad = null;
    }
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
      if (!this.canUseOfflineFallback(err)) {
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
    if (!ws) throw new Error('未找到指定的工作空间');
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
      if (!this.canUseOfflineFallback(e)) {
        ws.name = prevName;
        ws.icon = prevIcon;
        ws.storageQuotaBytes = prevQuota;
        this.notify();
        throw e;
      }
      return ws;
    }
  }

  public async deleteWorkspace(wsId: string): Promise<boolean> {
    try {
      await apiClient.deleteWorkspace(wsId);
    } catch (e: any) {
      if (!this.canUseOfflineFallback(e)) {
        throw e;
      }
    }

    delete this.members[wsId];
    this.workspaces = this.workspaces.filter((w) => w.id !== wsId);
    if (this.workspaces.length === 0) {
      const fallback = await this.createWorkspace('默认团队空间', `default-${Date.now().toString(36)}`);
      this.activeWorkspaceId = fallback.id;
    } else if (this.activeWorkspaceId === wsId) {
      await this.setActiveWorkspace(this.workspaces[0].id);
    }
    this.notify();
    return true;
  }

  public async getAuditLogs(
    wsId?: string,
    query?: { docId?: string; action?: string; limit?: number; offset?: number },
  ): Promise<AuditLogDto[]> {
    const targetWsId = wsId || this.activeWorkspaceId;
    if (!targetWsId || this.isDemoMode) return [];
    try {
      return await apiClient.getAuditLogs(targetWsId, query);
    } catch {
      return [];
    }
  }

  public async getStorageStats(wsId?: string): Promise<WorkspaceStorageStatsDto> {
    const targetWsId = wsId || this.activeWorkspaceId;
    if (!targetWsId || this.isDemoMode) {
      return { totalBytes: 0, totalFiles: 0, quotaBytes: 1024 * 1024 * 1024, usedPercentage: 0, topFiles: [] };
    }
    try {
      return await apiClient.getWorkspaceStorageStats(targetWsId);
    } catch {
      return { totalBytes: 0, totalFiles: 0, quotaBytes: 1024 * 1024 * 1024, usedPercentage: 0, topFiles: [] };
    }
  }

  public async getWorkspaceAttachments(
    wsId?: string,
    query?: WorkspaceAttachmentQueryDto,
  ): Promise<AttachmentDto[]> {
    const targetWsId = wsId || this.activeWorkspaceId;
    if (!targetWsId || this.isDemoMode) return [];
    try {
      return await apiClient.getWorkspaceAttachments(targetWsId, query);
    } catch {
      return [];
    }
  }

  public async deleteAttachment(attId: string): Promise<boolean> {
    const res = await apiClient.deleteAttachment(attId);
    return res.success;
  }

  public getTree(): ExtendedDocNode[] {
    syncLocksToTree(this.tree, this.locks);
    return this.tree;
  }

  public getAllDocs(): ExtendedDocNode[] {
    return collectAllDocsFromTree(this.tree);
  }

  public findDoc(id: string): ExtendedDocNode | null {
    return findDocInTree(this.tree, id);
  }

  public getBreadcrumbTrail(docId: string): BreadcrumbItem[] {
    return getBreadcrumbTrailFromTree(this.tree, docId);
  }

  public getAdjacentDocs(docId: string): { prev: ExtendedDocNode | null; next: ExtendedDocNode | null } {
    return getAdjacentDocsInTree(this.tree, docId);
  }

  public async createDoc(
    arg1?: string | null,
    arg2?: string,
    isRestricted = false,
    optionsOrAst?: CreateDocOptions | Record<string, any>,
  ): Promise<ExtendedDocNode> {
    const options: CreateDocOptions | undefined = optionsOrAst
      ? isCreateDocOptions(optionsOrAst)
        ? optionsOrAst
        : { initialAst: optionsOrAst }
      : undefined;
    let parentId: string | null = null;
    let title = '未命名知识页';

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
    const buildOfflineCreated = () => {
      const newId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const offlineContentMd =
        options?.contentMd ||
        (options?.initialAst ? astToMarkdown(options.initialAst) : undefined);
      return {
        id: newId,
        parentId: parentId || null,
        workspaceId: wsId,
        title: title || '未命名知识页',
        treePath: parentId ? `/${parentId}/${newId}/` : `/${newId}/`,
        rank: generateRankBetween(
          (parentId ? this.findDoc(parentId)?.children : this.tree)?.at(-1)?.rank,
        ),
        ...(options?.icon !== undefined ? { icon: options.icon } : {}),
        ...(options?.cover !== undefined ? { cover: options.cover } : {}),
        ...(offlineContentMd ? { contentMd: offlineContentMd } : {}),
        ...(options?.initialAst ? { contentAst: options.initialAst } : {}),
        isRestricted: Boolean(isRestricted),
        isLocked: false,
        lockedBy: null,
        children: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    };

    let created: any;
    if (this.isDemoMode) {
      created = buildOfflineCreated();
    } else {
      try {
        created = await apiClient.createDocument({
          workspaceId: wsId,
          parentId,
          title: title || '未命名知识页',
          ...(isRestricted ? { isRestricted: true } : {}),
          ...(options?.initialAst ? { initialAst: options.initialAst } : {}),
          ...(options?.icon !== undefined ? { icon: options.icon } : {}),
          ...(options?.cover !== undefined ? { cover: options.cover } : {}),
        });
      } catch (err: any) {
        if (!this.canUseOfflineFallback(err)) {
          throw err;
        }
        created = buildOfflineCreated();
      }
    }

    const resolvedIcon = created.icon !== undefined ? created.icon : options?.icon;
    const resolvedCover = created.cover !== undefined ? created.cover : options?.cover;
    const resolvedContentMd =
      created.contentMd ||
      options?.contentMd ||
      (options?.initialAst ? astToMarkdown(options.initialAst) : undefined);
    const resolvedContentAst = created.contentAst || options?.initialAst;

    const newNode: DocNodeWithAst = {
      id: created.id,
      parentId: created.parentId,
      workspaceId: created.workspaceId,
      title: created.title,
      treePath: created.treePath,
      rank: created.rank,
      ...(resolvedIcon !== undefined ? { icon: resolvedIcon } : {}),
      ...(resolvedCover !== undefined ? { cover: resolvedCover } : {}),
      ...(resolvedContentMd ? { contentMd: resolvedContentMd } : {}),
      ...(resolvedContentAst ? { contentAst: resolvedContentAst } : {}),
      isRestricted: created.isRestricted,
      isLocked: created.isLocked,
      lockedBy: created.lockedBy,
      ...(created.reviewAt !== undefined ? { reviewAt: created.reviewAt } : {}),
      children: [],
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    };

    if (created.effectivePermission) {
      this.effectivePermissions[created.id] = normalizeDocPermission(created.effectivePermission);
    }

    if ((this.activeWorkspaceId || this.workspaces[0]?.id) !== wsId || this.findDoc(created.id)) {
      return newNode;
    }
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
    const update = previous
      .catch(() => {})
      .then(async () => {
        if (generation !== this.sessionGeneration) throw new Error('账号已切换，请重新操作');
        let resultTitle = title;
        let resultUpdatedAt = new Date().toISOString();
        if (!this.isDemoMode) {
          try {
            const result = await apiClient.updateDocumentTitle(id, title);
            resultTitle = result.title;
            resultUpdatedAt = result.updatedAt;
          } catch (err) {
            if (!this.canUseOfflineFallback(err)) throw err;
          }
        }
        if (generation !== this.sessionGeneration) return;
        const node = this.findDoc(id);
        if (node) {
          node.title = resultTitle;
          node.updatedAt = resultUpdatedAt;
          this.notify();
        }
      });
    this.titleUpdates.set(id, update);
    try {
      await update;
    } finally {
      if (this.titleUpdates.get(id) === update) this.titleUpdates.delete(id);
    }
  }

  /** 仅同步本地视图树预览，不发冗余 REST 请求（用于远端 CRDT 元数据广播）。 */
  public applyRemoteDocMeta(
    id: string,
    meta: UpdateDocumentMetaDto,
  ): void {
    const node = this.findDoc(id);
    if (!node) return;
    let changed = false;
    if (meta.icon !== undefined && meta.icon !== node.icon) {
      node.icon = meta.icon ?? null;
      changed = true;
    }
    if (meta.cover !== undefined && meta.cover !== node.cover) {
      node.cover = meta.cover ?? null;
      changed = true;
    }
    if (meta.reviewAt !== undefined && meta.reviewAt !== node.reviewAt) {
      node.reviewAt = meta.reviewAt ?? null;
      if (this.locks[id]) {
        this.locks[id].reviewAt = node.reviewAt;
      }
      changed = true;
    }
    if (changed) {
      node.updatedAt = new Date().toISOString();
      this.notify();
    }
  }

  public updateDocMeta(id: string, meta: UpdateDocumentMetaDto): void {
    const node = this.findDoc(id);
    if (!node) return;

    const iconChanged = meta.icon !== undefined && meta.icon !== node.icon;
    const coverChanged = meta.cover !== undefined && meta.cover !== node.cover;
    const reviewAtChanged = meta.reviewAt !== undefined && meta.reviewAt !== node.reviewAt;
    if (!iconChanged && !coverChanged && !reviewAtChanged) return;

    const prevIcon = node.icon;
    const prevCover = node.cover;
    const prevReviewAt = node.reviewAt;
    const prevUpdatedAt = node.updatedAt;

    if (iconChanged) node.icon = meta.icon ?? null;
    if (coverChanged) node.cover = meta.cover ?? null;
    if (reviewAtChanged) {
      node.reviewAt = meta.reviewAt ?? null;
      if (this.locks[id]) {
        this.locks[id].reviewAt = node.reviewAt;
      }
    }
    node.updatedAt = new Date().toISOString();
    this.notify();

    if (this.isDemoMode) return;

    apiClient.updateDocumentMeta(id, meta).catch((err) => {
      if (this.canUseOfflineFallback(err)) return;
      node.icon = prevIcon;
      node.cover = prevCover;
      node.reviewAt = prevReviewAt;
      if (this.locks[id]) {
        this.locks[id].reviewAt = prevReviewAt ?? null;
      }
      node.updatedAt = prevUpdatedAt;
      this.lastError = err instanceof Error ? err.message : '更新文档图标、封面或复审日期失败';
      this.notify();
    });
  }

  public async getDocumentAcls(
    docId: string,
  ): Promise<{ isRestricted: boolean; whitelist: AclItemDto[] }> {
    return apiClient.getDocumentAcls(docId);
  }

  public async setDocumentAcls(
    docId: string,
    isRestricted: boolean,
    whitelist: Array<{ userId: string; permission: 'READ' | 'EDIT' }>,
  ): Promise<{ isRestricted: boolean; whitelist: AclItemDto[] }> {
    const res = await apiClient.setDocumentAcls(docId, { isRestricted, whitelist });
    const node = this.findDoc(docId);
    if (node) {
      node.isRestricted = res.isRestricted;
      node.updatedAt = new Date().toISOString();
      this.notify();
    }
    return res;
  }

  /** 切换受限访问状态时先拉取已有白名单，避免清空已授权成员列表。 */
  public async toggleRestricted(id: string): Promise<void> {
    const node = this.findDoc(id);
    if (!node) return;
    const desired = !node.isRestricted;

    let preservedWhitelist: Array<{ userId: string; permission: 'READ' | 'EDIT' }> = [];
    try {
      const current = await apiClient.getDocumentAcls(id);
      preservedWhitelist = (current.whitelist || []).map((entry) => ({
        userId: entry.userId,
        permission: entry.permission,
      }));
    } catch (err) {
      if (err instanceof ApiRequestError || !this.canUseOfflineFallback(err)) {
        throw err;
      }
    }

    try {
      const result = await apiClient.setDocumentAcls(id, {
        isRestricted: desired,
        whitelist: preservedWhitelist,
      });
      node.isRestricted = result.isRestricted;
    } catch (error) {
      if (!this.canUseOfflineFallback(error)) throw error;
      node.isRestricted = desired;
    }
    node.updatedAt = new Date().toISOString();
    this.notify();
  }

  public getDocContentAst(id: string): Record<string, any> | undefined {
    const node = this.findDoc(id) as DocNodeWithAst | null;
    return node?.contentAst;
  }

  public updateDocContent(id: string, contentMd: string, contentAst?: Record<string, any>): void {
    const node = this.findDoc(id) as DocNodeWithAst | null;
    if (node) {
      node.contentMd = contentMd;
      if (contentAst !== undefined) {
        node.contentAst = contentAst;
      }
      node.updatedAt = new Date().toISOString();
      this.notify();
    }
  }

  public updateContentMd(id: string, contentMd: string): void {
    this.updateDocContent(id, contentMd);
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
      if (item.treePath.startsWith(oldPath)) {
        item.treePath = moved.treePath + item.treePath.slice(oldPath.length);
      }
      item.children?.forEach(updatePath);
    };
    updatePath(currentNode);

    removeDocFromTree(this.tree, docId);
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

  public async deleteDoc(id: string): Promise<void> {
    const node = this.findDoc(id);
    if (!node) throw new Error('文档不在当前目录中');
    try {
      const result = await apiClient.softDeleteDocument(id);
      if (!result.success) throw new Error('服务端未确认删除');
    } catch (err) {
      if (!this.canUseOfflineFallback(err)) throw err;
    }
    if ((this.activeWorkspaceId || this.workspaces[0]?.id) === node.workspaceId && this.findDoc(id)) {
      this.trash.push({
        id: node.id,
        workspaceId: node.workspaceId,
        title: node.title,
        parentId: node.parentId,
        treePath: node.treePath,
        deletedAt: new Date().toISOString(),
      });
      removeDocFromTree(this.tree, id);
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
    this.trash = list.map((item) => ({
      id: item.id,
      workspaceId: item.workspaceId,
      title: item.title,
      parentId: item.parentId,
      treePath: item.treePath,
      deletedAt: item.updatedAt,
      effectivePermission: item.effectivePermission
        ? normalizeDocPermission(item.effectivePermission)
        : undefined,
    }));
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
      this.trash = this.trash.filter(
        (item) => item.id !== id && (!target || !item.treePath.startsWith(target.treePath)),
      );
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
        if (!this.canUseOfflineFallback(e)) throw e;
      }
      if (generation !== this.sessionGeneration || this.activeWorkspaceId !== doc.workspaceId) return;
      this.favorites = this.favorites.filter((f) => f.id !== docId);
      this.favoriteItems.delete(docId);
      doc.isFavorite = false;
    } else {
      let item: FavoriteItemDto | undefined;
      try {
        item = await apiClient.addFavorite(docId);
      } catch (e: any) {
        if (!this.canUseOfflineFallback(e)) throw e;
      }
      if (generation !== this.sessionGeneration || this.activeWorkspaceId !== doc.workspaceId) return;
      if (item) this.favoriteItems.set(docId, item);
      this.favorites.push(doc);
      doc.isFavorite = true;
    }
    this.notify();
  }

  public async moveFavorite(docId: string, targetId: string, after: boolean): Promise<void> {
    if (docId === targetId) return;
    const doc = this.favorites.find((item) => item.id === docId);
    if (!doc) return;
    const workspaceId = this.activeWorkspaceId;
    const generation = this.sessionGeneration;
    const next = this.favorites.filter((item) => item.id !== docId);
    const target = next.findIndex((item) => item.id === targetId);
    if (target < 0) return;
    const index = target + (after ? 1 : 0);
    const row = this.favoriteItems.get(docId);
    const prevRank = this.favoriteItems.get(next[index - 1]?.id)?.rank;
    const nextRank = this.favoriteItems.get(next[index]?.id)?.rank;
    const saved = !this.isDemoMode && workspaceId && row
      ? await apiClient.reorderFavorites(workspaceId, { favoriteId: row.id, prevRank, nextRank })
      : undefined;
    if (!this.isDemoMode && !saved) throw new Error('收藏顺序未加载，请刷新后重试');
    if (generation !== this.sessionGeneration || workspaceId !== this.activeWorkspaceId) return;
    if (saved) this.favoriteItems.set(docId, saved);
    next.splice(index, 0, doc);
    this.favorites = next;
    this.notify();
  }

  public async saveWorkspaceTag(name: string, color: string, id?: string): Promise<void> {
    const workspaceId = this.activeWorkspaceId;
    if (!workspaceId) return;
    if (this.isDemoMode) {
      const existing = this.tags.find((item) => item.id === id);
      if (existing) Object.assign(existing, { name, color });
      else this.createTag(name, color);
      this.notify();
      return;
    }
    const generation = this.sessionGeneration;
    const saved = id ? await apiClient.updateTag(id, name, color) : await apiClient.createTag(workspaceId, name, color);
    if (generation !== this.sessionGeneration || workspaceId !== this.activeWorkspaceId) return;
    const existing = this.tags.find((item) => item.id === saved.id);
    if (existing) Object.assign(existing, saved);
    else this.tags.push(saved);
    this.notify();
  }

  public async removeWorkspaceTag(id: string): Promise<void> {
    const workspaceId = this.activeWorkspaceId;
    const generation = this.sessionGeneration;
    if (!this.isDemoMode) await apiClient.deleteTag(id);
    if (generation !== this.sessionGeneration || workspaceId !== this.activeWorkspaceId) return;
    this.tags = this.tags.filter((item) => item.id !== id);
    for (const doc of this.getAllDocs()) doc.tags = doc.tags?.filter((tag) => tag !== id);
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

    if (this.activeWorkspaceId && !this.isDemoMode) {
      apiClient
        .createTag(this.activeWorkspaceId, name, color)
        .then((res) => {
          newTag.id = res.id;
          this.notify();
        })
        .catch((err) => {
          if (this.canUseOfflineFallback(err)) return;
          this.tags = this.tags.filter((t) => t.id !== newTag.id);
          this.lastError = err instanceof Error ? err.message : '创建标签失败';
          this.notify();
        });
    }
    return newTag;
  }

  public async createDocumentTag(docId: string, name: string, color: string): Promise<void> {
    const workspaceId = this.activeWorkspaceId;
    const generation = this.sessionGeneration;
    if (!workspaceId || !apiClient.getToken() || this.isDemoMode) {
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
    const snapshot = [...this.tags];
    this.tags = this.tags.filter((t) => t.id !== id);
    this.notify();
    apiClient.deleteTag(id).catch((err) => {
      if (this.canUseOfflineFallback(err)) return;
      this.tags = snapshot;
      this.lastError = err instanceof Error ? err.message : '删除标签失败';
      this.notify();
    });
  }

  public attachTag(docId: string, tagId: string): void {
    const doc = this.findDoc(docId);
    const prevTags = doc?.tags ? [...doc.tags] : undefined;
    if (doc) {
      if (!doc.tags) doc.tags = [];
      if (!doc.tags.includes(tagId)) doc.tags.push(tagId);
      this.notify();
    }
    apiClient.attachTag(docId, tagId).catch((err) => {
      if (this.canUseOfflineFallback(err)) return;
      if (doc) doc.tags = prevTags || [];
      this.lastError = err instanceof Error ? err.message : '绑定标签失败';
      this.notify();
    });
  }

  public detachTag(docId: string, tagId: string): void {
    const doc = this.findDoc(docId);
    const prevTags = doc?.tags ? [...doc.tags] : undefined;
    if (doc && doc.tags) {
      doc.tags = doc.tags.filter((t) => t !== tagId);
      this.notify();
    }
    apiClient.detachTag(docId, tagId).catch((err) => {
      if (this.canUseOfflineFallback(err)) return;
      if (doc) doc.tags = prevTags || [];
      this.lastError = err instanceof Error ? err.message : '移除标签失败';
      this.notify();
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
      reviewAt?: string | null;
    },
  ): void {
    const locked = event.type === 'DOC_LOCKED';
    const node = this.findDoc(docId);
    const resolvedReviewAt =
      event.reviewAt !== undefined
        ? event.reviewAt
        : (this.locks[docId]?.reviewAt ?? node?.reviewAt ?? null);
    this.locks[docId] = {
      docId,
      isLocked: locked,
      lockedBy: locked ? event.lockedBy || null : null,
      lockedByName: locked ? event.username || '其他成员' : null,
      lockedAt: locked ? event.lockedAt || new Date().toISOString() : null,
      lockReason: locked ? event.lockReason ?? null : null,
      reviewAt: resolvedReviewAt,
    };
    if (node) {
      node.isLocked = locked;
      node.lockedBy = this.locks[docId].lockedBy;
      node.lockedAt = this.locks[docId].lockedAt;
      node.lockReason = this.locks[docId].lockReason;
      if (event.reviewAt !== undefined) {
        node.reviewAt = event.reviewAt;
      }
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
        reviewAt: doc?.reviewAt ?? null,
      };
    }
    return this.locks[docId];
  }

  public async acquireLock(
    docId: string,
    _userId?: string,
    userName?: string,
    reason?: string,
    reviewAt?: string | null,
  ): Promise<void> {
    const node = this.findDoc(docId);
    if (this.isDemoMode) {
      const resolvedLockedBy = _userId || 'user-demo';
      const lockedAt = new Date().toISOString();
      const resolvedReviewAt =
        reviewAt !== undefined
          ? reviewAt
          : (this.locks[docId]?.reviewAt ?? node?.reviewAt ?? null);
      this.locks[docId] = {
        docId,
        isLocked: true,
        lockedBy: resolvedLockedBy,
        lockedByName: userName || '体验用户',
        lockedAt,
        lockReason: reason ?? null,
        reviewAt: resolvedReviewAt,
      };
      if (node) {
        node.isLocked = true;
        node.lockedBy = resolvedLockedBy;
        node.lockedAt = lockedAt;
        node.lockReason = reason ?? null;
        if (reviewAt !== undefined) {
          node.reviewAt = resolvedReviewAt;
        }
      }
      this.notify();
      return;
    }

    const res =
      reviewAt !== undefined
        ? await apiClient.acquireLock(docId, reason, reviewAt)
        : await apiClient.acquireLock(docId, reason);
    if (!res.isLocked || !res.lockedBy) {
      throw new Error('服务端未确认定稿锁定状态');
    }
    const resolvedReviewAt =
      res.reviewAt !== undefined
        ? res.reviewAt
        : reviewAt !== undefined
          ? reviewAt
          : (this.locks[docId]?.reviewAt ?? node?.reviewAt ?? null);
    this.locks[docId] = {
      docId,
      isLocked: true,
      lockedBy: res.lockedBy,
      lockedByName:
        res.lockedByName || userName || apiClient.getCurrentUser()?.username || '当前用户',
      lockedAt: res.lockedAt || new Date().toISOString(),
      lockReason: res.lockReason ?? reason ?? null,
      reviewAt: resolvedReviewAt,
    };
    if (node) {
      node.isLocked = true;
      node.lockedBy = res.lockedBy;
      node.lockedAt = this.locks[docId].lockedAt;
      node.lockReason = this.locks[docId].lockReason;
      if (res.reviewAt !== undefined || reviewAt !== undefined) {
        node.reviewAt = resolvedReviewAt;
      }
    }
    this.notify();
  }

  public async unlock(docId: string, _userId?: string): Promise<void> {
    return this.releaseLock(docId);
  }

  public async releaseLock(docId: string): Promise<void> {
    const node = this.findDoc(docId);
    const preservedReviewAt = this.locks[docId]?.reviewAt ?? node?.reviewAt ?? null;
    if (this.isDemoMode) {
      this.locks[docId] = {
        docId,
        isLocked: false,
        lockedBy: null,
        lockedByName: null,
        lockedAt: null,
        lockReason: null,
        reviewAt: preservedReviewAt,
      };
      if (node) {
        node.isLocked = false;
        node.lockedBy = null;
        node.lockedAt = null;
        node.lockReason = null;
      }
      this.notify();
      return;
    }

    const res = await apiClient.releaseLock(docId);
    if (!res.success) throw new Error('服务端未确认解除定稿锁定');
    this.locks[docId] = {
      docId,
      isLocked: false,
      lockedBy: null,
      lockedByName: null,
      lockedAt: null,
      lockReason: null,
      reviewAt: preservedReviewAt,
    };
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
      if (this.canUseOfflineFallback(err)) {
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
      if (localMatch && this.canUseOfflineFallback(err)) {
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
      if (this.canUseOfflineFallback(err)) {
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
      if (this.canUseOfflineFallback(err)) {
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

  public async loadComments(docId: string, options?: { reportFailures?: boolean }): Promise<CommentDto[]> {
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
    } catch (err) {
      if (!this.canUseOfflineFallback(err)) {
        if (options?.reportFailures) throw err;
        this.lastError = err instanceof Error ? err.message : '加载评论失败';
      }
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
      if (this.canUseOfflineFallback(err)) {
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
    let nextResolved = !comment.isResolved;
    let nextUpdatedAt = new Date().toISOString();
    if (!this.isDemoMode && !commentId.startsWith('local-comment-')) {
      try {
        const updated = await apiClient.resolveComment(commentId, nextResolved);
        nextResolved = updated.isResolved;
        nextUpdatedAt = updated.updatedAt;
      } catch (err: any) {
        if (!this.canUseOfflineFallback(err)) throw err;
      }
    }
    if (generation === this.sessionGeneration) {
      comment.isResolved = nextResolved;
      comment.updatedAt = nextUpdatedAt;
      this.notify();
    }
  }

  public async deleteComment(docId: string, commentId: string): Promise<void> {
    const generation = this.sessionGeneration;
    if (!this.isDemoMode && !commentId.startsWith('local-comment-')) {
      try {
        const result = await apiClient.deleteComment(commentId);
        if (!result.success) throw new Error('服务端未确认删除');
      } catch (err: any) {
        if (!this.canUseOfflineFallback(err)) throw err;
      }
    }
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
        disableCopy: s.disableCopy,
        includeChildren: s.includeChildren,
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
    includeChildren?: boolean,
  ): Promise<DocShareItem> {
    let allowExport = false;
    let password: string | undefined;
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
      ...(includeChildren !== undefined ? { includeChildren } : {}),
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

    const walk = (nodes: ExtendedDocNode[]) => {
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
        if (matchedSnippet) results.push({ doc: node, matchedSnippet });
        if (node.children) walk(node.children);
      }
    };
    walk(this.tree);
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
    if (!this.members[targetWsId]) this.members[targetWsId] = [];

    try {
      const realMember = await apiClient.addMember(targetWsId, email, role.toString());
      this.members[targetWsId] = this.members[targetWsId].filter(
        (m) => m.id !== realMember.id && m.userId !== realMember.userId,
      );
      this.members[targetWsId].push(realMember);
      this.notify();
      return realMember;
    } catch (err: any) {
      if (this.canUseOfflineFallback(err)) {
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
      if (prevMember) prevMember.role = updated.role;
      this.notify();
      return updated;
    } catch (e: any) {
      if (!this.canUseOfflineFallback(e)) {
        if (prevMember && oldRole !== undefined) {
          prevMember.role = oldRole;
          this.notify();
        }
        throw e;
      }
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
      if (!this.canUseOfflineFallback(e)) {
        this.members[targetWsId] = originalList;
        this.notify();
        throw e;
      }
      return true;
    }
  }
}

export const kbStore = new KnowledgeBaseStore();
