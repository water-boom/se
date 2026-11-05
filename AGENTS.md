# SyncNote 工程开发规范与 Agent 行为守则 (CLAUDE.md)

本文件是面向 AI Coding Agent（如 Claude Code, Cursor, Windsurf, Antigravity）的**工程开发宪法**。在执行任何代码编写、重构或调试任务前，必须严格阅读并遵循以下原则。

---

## 1. 项目概况与架构基准

* **项目名称**：在线文档与团队知识库系统（SyncNote）
* **项目根目录**：`d:\draft\se`
* **核心规范文档（单一事实来源 Ground Truth）**：
  * [01_需求分析文档.md](file:///d:/draft/se/docs/01_需求分析文档.md)：业务功能规格（FR-01 ~ FR-19）、业务规则（BR-01 ~ BR-09）与标准用例。
  * [02_系统设计文档.md](file:///d:/draft/se/docs/02_系统设计文档.md)：系统架构、13 张物理基表、54 个 REST API 契约与 5 大核心算法实现。
* **工程架构**：基于 `pnpm` Workspaces 的 Monorepo 体系：
  * `apps/web`：React 18 + Vite + Tiptap + TailwindCSS（前端 SPA 应用）；
  * `apps/server`：NestJS + Prisma ORM（核心 REST API 业务服务）；
  * `apps/collab`：Hocuspocus + Yjs + Redis（WebSocket 实时协同服务）；
  * `packages/shared`：前后端通用 TypeScript 类型、枚举、DTO 契约包（`@syncnote/shared`）。

---

## 2. 常用开发与构建指令

```bash
# 1. 基础设施容器一键启停
docker compose up -d              # 启动 PostgreSQL, Redis, MinIO (含自动建桶), Meilisearch
docker compose down               # 停止所有容器

# 2. 依赖安装与全局构建
pnpm install                      # 安装全工作区依赖
pnpm build                        # 全工作区编译打包
pnpm typecheck                    # 全工作区严格类型检查 (tsc --noEmit)
pnpm test                         # 运行单元测试套件

# 3. 数据库迁移与客户端生成
pnpm --filter @syncnote/server prisma generate     # 生成 Prisma Client
pnpm --filter @syncnote/server prisma migrate dev  # 执行迁移并生成 DDL

# 4. 各应用独立启动
pnpm --filter @syncnote/server dev   # 启动 NestJS 业务服务 (:3000)
pnpm --filter @syncnote/collab dev   # 启动 Hocuspocus 协同服务 (:1234)
pnpm --filter @syncnote/web dev      # 启动前端开发调试服务器 (:5173)
```

---

## 3. Agent 核心行为铁律（Hard Constraints）

### 铁律一：严格遵循规范文档，严禁凭空臆造
1. **接口对齐**：所有 RESTful API 路由名、HTTP 方法、请求参数与返回值必须 100% 严格匹配 `docs/02_系统设计文档.md` 第 5 章。严禁自行发明未在设计文档中定义的路由。
2. **数据模型对齐**：数据库严格固定为 **13 张物理基表**，表名、字段名必须与 `docs/02_系统设计文档.md` 第 4.3 节给出的 Prisma Schema 完全一致。严禁随意增删列或篡改外键级联策略。
3. **单一事实来源**：所有 DTO 与枚举（如 `UserRole`, `PermissionLevel`, `CreateDocumentDto` 等）必须在 `packages/shared/src/types.ts` 中定义并导出，前端与后端必须直接引用，严禁两端各自私自定义。

### 铁律二：步进式任务推进，严禁无序大跃进
1. 必须严格按照 `TASKS.md` 中的阶段与原子任务序号（Task-01, Task-02...）逐项推进。
2. **每次对话只专注完成 1 个原子任务卡**。
3. 任务卡完成的验收准则（DoD）：
   * 目标代码落盘且无未完成的 TODO；
   * 执行 `pnpm typecheck` 零类型报错；
   * 编写或执行对应的单元测试用例，结果全绿通过；
   * 测试通过后，在 `TASKS.md` 中将对应的 `[ ]` 勾选为 `[x]`。

### 铁律三：关键算法实现底线
1. **LexoRank 算法**：严禁使用手写的简单折半算法或带 `:` 比较的字符串，必须严格按照 `02_系统设计文档.md` 第 6.1 节修复后的 Base-36 算法实现，确保同级排序在数据库 `ORDER BY rank ASC` 下严格单调递增。
2. **三级权限判定守卫**：实现 `DocumentPermissionGuard` 时，严禁出现 `!userId` 阻断登录用户的逻辑！外链合法凭据必须对已登录用户与匿名访客一视同仁。
3. **历史版本恢复**：必须遵循前向追加原则（Forward Rollback），恢复历史版本时必须单调递增生成 $V_{n+1}$，严禁物理删除中间快照。
4. **回收站孤儿自愈**：恢复文档时，若原父级已被粉碎或仍在回收站中，必须自动清空 `parentId` 并将物化路径重置为根目录格式，安全归位于空间根目录。
