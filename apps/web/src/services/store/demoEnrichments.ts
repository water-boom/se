import type { ExtendedDocNode, LockState } from './models';

type DocNodeWithAst = ExtendedDocNode & { contentAst?: Record<string, any> };

export interface DemoDocEnrichment {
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

export function buildDemoEnrichments(): Record<string, DemoDocEnrichment> {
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

/**
 * 将演示文档的富文本 AST 与默认定稿锁属性注入目录树（仅补齐空白字段，不覆盖已有修改）。
 */
export function applyDemoEnrichmentsToTree(
  nodes: ExtendedDocNode[],
  locks: Record<string, LockState>,
  forceLockDefaults: boolean,
): boolean {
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
        if (spec.isLocked && (forceLockDefaults || node.reviewAt === undefined)) {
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
          locks[node.id] = {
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
