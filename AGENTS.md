# Noter（原 SyncNote）工程开发规范与 Agent 行为守则

本文件是 Noter 项目在重构与日常开发中的**工程规范基线**。在执行需求整理、架构重构、代码编写或调试任务前，应严格遵循以下约定。

---

## 1. 项目概况与单一事实来源

* **项目名称**：在线文档与团队知识库系统（Noter，内部工作区包作用域沿用 `@syncnote/*`）
* **项目定位**：软件工程项目——面向团队协作的简化版 Notion / 语雀 / Confluence 多人知识管理平台，坚持核心功能闭环可靠、界面信息架构清晰、100% 离线与局域网自托管。
* **核心规范文档（Ground Truth）**：
  * [01_需求规格说明书.md](file:///d:/draft/se/docs/01_需求规格说明书.md)：重构后的产品定位、三层复合权限模型、功能规格（FR-01 ~ FR-16）、前端信息架构（IA）与非功能约束。
  * [02_系统设计与重构规范.md](file:///d:/draft/se/docs/02_系统设计与重构规范.md)：Monorepo 架构、核心架构决策（ADR-01 ~ ADR-06）、目标数据库 Schema、REST/WebSocket 契约与关键算法规范。
  * `docs/archive/` 目录为历史早期草稿与中期验收归档，**不再作为开发与需求依据**。
* **Monorepo 工作区结构（`pnpm` Workspaces）**：
  * `apps/web`：React 18 + Vite + Tiptap v3 + TailwindCSS 前端 SPA 应用；
  * `apps/server`：NestJS + Prisma ORM 核心 REST API 业务服务；
  * `apps/collab`：Hocuspocus + Yjs + Redis WebSocket 实时协同服务；
  * `packages/shared`：前后端共享 TypeScript 枚举、领域类型与 DTO 契约（`@syncnote/shared`）；
  * `packages/mcp-server`：面向外部 AI Agent 的精简只读检索与文档状态感知 MCP 服务。

---

## 2. 常用开发与构建指令

```bash
# 1. 基础设施容器一键启停
docker compose up -d              # 启动 PostgreSQL, Redis, MinIO, Meilisearch
docker compose down               # 停止所有容器

# 2. 依赖安装、类型检查与构建
pnpm install                      # 安装全工作区依赖
pnpm typecheck                    # 全工作区严格类型检查 (tsc --noEmit)
pnpm build                        # 全工作区编译打包
pnpm test                         # 运行单元测试套件

# 3. 数据库迁移与 Prisma Client 生成
pnpm --filter @syncnote/server prisma generate
pnpm --filter @syncnote/server prisma migrate dev

# 4. 各应用独立启动
pnpm --filter @syncnote/server dev   # 启动 NestJS 业务服务 (:3000)
pnpm --filter @syncnote/collab dev   # 启动 Hocuspocus 协同服务 (:1234)
pnpm --filter @syncnote/web dev      # 启动前端开发服务器 (:5173)
```

---

## 3. 核心工程约束

### 3.1 契约同步与单一事实来源
1. **类型共享**：所有跨端枚举与 DTO（如 `UserRole`、`DocPermission`、`SharePermission`、`AuditAction` 等）统一在 [types.ts](file:///d:/draft/se/packages/shared/src/types.ts) 中定义并导出，前后端直接引用，严禁私自重复声明冲突类型。
2. **文档与代码同步演进**：任何涉及数据模型、REST API、WebSocket 协议或核心权限规则的改动，必须同步更新 [01_需求规格说明书.md](file:///d:/draft/se/docs/01_需求规格说明书.md) 或 [02_系统设计与重构规范.md](file:///d:/draft/se/docs/02_系统设计与重构规范.md)，严禁文档与代码长期脱节。
3. **禁止空壳占位**：不引入设计范围外或未接通后端的假按钮、假入口；暂不实现的概念特性（如双向链接、AI 润色）不留在生产 UI 中误导用户。

### 3.2 离线与自托管基线
1. **100% 离线局域网可用**：严禁在前端或服务运行时依赖公网 CDN（如外链字体、外链 Tailwind CDN、公网图标脚本等）。静态资源、字体、KaTeX 样式与组件均须随包本地化打包。

### 3.3 不可破坏的核心领域不变量
1. **三层复合权限模型**：所有文档访问与操作必须遵循「空间角色（RBAC）兜底 -> 单文档 ACL 显式覆盖/阻断继承（`is_restricted`） -> 定稿治理锁独立正交校验」；无权限内部资源统一返回 `404` 防资源存在性探测；合法外链凭据对登录用户与匿名访客一视同仁。
2. **定稿治理锁语义**：多人实时协同（CRDT）为默认编辑态；文档锁定是独立于并发控制之外的业务定稿治理锁，锁定期间拦截一切内容/元数据变更与协同写入，仅授权解锁主体可恢复可写。
3. **可见性与脱敏隔离**：文档「版本快照」与「修改记录（审计）」对只读成员（`VIEWER`）与外链访客严格隔离不可见；匿名外链访客评论使用独立访客字段落库，严禁在 `user` 表伪造假用户。
4. **Base-36 LexoRank**：目录树与收藏排序必须使用无冒号（`:`）的 Base-36 LexoRank 算法，确保在数据库 `ORDER BY rank ASC` 下严格单调递增，移动父节点时必须执行成环校验。
5. **前向版本恢复与协同热重置**：恢复历史版本必须采用前向追加（生成 $V_{n+1}$）并在恢复前自动备份当前态，严禁删除中间历史快照；恢复后必须同步重置协同状态与 `collabRevision` 并通知客户端热刷新。
6. **附件生命周期闭环**：文档彻底粉碎时必须清理文档关联附件记录，并在 SHA-256 引用计数归零（不被其他文档或历史版本引用）时物理清理对象存储文件；恢复回收站文档若原父级不存在或仍在回收站，须自动归位空间根目录。

### 3.4 变更验证纪律
1. 完成重构或功能修改后，须运行相关受影响模块的 `pnpm typecheck` 与对应单元/集成测试，确认真实通过后再汇报结果。
