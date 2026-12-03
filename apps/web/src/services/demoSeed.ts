import { UserRole } from '@syncnote/shared';
import type { WorkspaceSummary } from '@syncnote/shared';

export interface DemoTagItem {
  id: string;
  name: string;
  color: string;
}

export const DEFAULT_DEMO_TAGS: DemoTagItem[] = [
  { id: 'tag-arch', name: '核心架构', color: '#B8422C' },
  { id: 'tag-spec', name: '设计系统', color: '#2F6F4E' },
  { id: 'tag-crdt', name: 'CRDT', color: '#5C5B57' },
  { id: 'tag-core', name: '指南', color: '#8B6F47' },
];

export function createDemoWorkspace(): WorkspaceSummary {
  return {
    id: 'ws-default',
    name: 'Noter 知识工坊',
    slug: 'workspace-default',
    ownerId: 'user-demo',
    icon: 'emblem:folio',
    role: UserRole.OWNER,
    createdAt: new Date().toISOString(),
  };
}

export function createDemoTree(workspaceId: string): any[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'doc-welcome',
      workspaceId,
      title: '2026 架构蓝图与协作工坊概览',
      icon: 'emblem:compass',
      cover: 'plate:topo',
      parentId: null,
      rank: '0|hzzzzz:',
      treePath: 'doc-welcome',
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      createdAt: now,
      updatedAt: now,
      contentMd:
        '一座经得起时间考验的团队知识库，应当如精装建筑年鉴般静谧、克制而秩序井然。Noter 将本地优先协同引擎与编辑级排版融合，让深度写作与团队评审回归文字本身。\n\n## 核心设计原则\n\n- **实时协同编辑**：多人并发编辑与亚秒级状态收敛\n- **层级知识目录**：Base-36 LexoRank 排序与自由块级拖拽\n- **定稿治理保护**：三层复合权限模型与独立定稿锁定\n- **版本快照回溯**：前向版本历史与逐行差异审阅',
      tags: ['tag-arch', 'tag-spec'],
      isFavorite: true,
      children: [
        {
          id: 'doc-guide',
          workspaceId,
          title: '快捷键与静谧编辑指南',
          icon: 'emblem:folio',
          cover: 'plate:washi',
          parentId: 'doc-welcome',
          rank: '0|i00000:',
          treePath: 'doc-welcome.doc-guide',
          isRestricted: false,
          isLocked: false,
          lockedBy: null,
          createdAt: now,
          updatedAt: now,
          contentMd:
            '## 常用排版与导航\n\n- 在段落行首键入 `/` 呼出排版块指令菜单\n- 使用 `Ctrl+K` 唤醒全局命令与文稿检索\n- 使用 `Ctrl+.` 隐去侧边边界进入专注写作模式',
          tags: ['tag-core'],
          isFavorite: false,
          children: [],
        },
        {
          id: 'doc-arch',
          workspaceId,
          title: '系统架构与 CRDT 收敛规范',
          icon: 'emblem:layers',
          cover: 'plate:bauhaus',
          parentId: 'doc-welcome',
          rank: '0|i00001:',
          treePath: 'doc-welcome.doc-arch',
          isRestricted: false,
          isLocked: false,
          lockedBy: null,
          createdAt: now,
          updatedAt: now,
          contentMd:
            '## 无中心冲突融合\n\n基于 Yjs 状态向量与 Redis Pub/Sub 事件总线，保证断网重连与跨终端状态一致性。\n\n> [!INFO] 定稿与回滚说明\n> 锁定状态下全员进入只读校验视图；历史回滚以正向前置快照追加生成，绝不抹除历史轨迹。',
          tags: ['tag-crdt', 'tag-arch'],
          isFavorite: false,
          children: [],
        },
      ],
    },
  ];
}
