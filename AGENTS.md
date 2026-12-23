# AGENTS.md — 在 Noter 仓库工作的规则

Noter 是 100% 离线 / 局域网自托管的团队文档与知识库（Notion / 语雀式），pnpm Monorepo。

本文件只规定**怎么在这里工作**，不重复产品规格的细节。产品与设计事实的唯一来源是 [docs/01_需求规格说明书.md](docs/01_需求规格说明书.md) 与 [docs/02_系统设计与重构规范.md](docs/02_系统设计与重构规范.md)；`docs/archive/` 仅作存档，不得作为实现依据。

## 0. 读什么、什么时候读

1. 任何任务：本文件；若子目录另有 `AGENTS.md`，就近者优先。
2. 改需求、权限、数据模型、REST/WS 契约：先读 docs/01 对应 BR/FR，再读 docs/02 对应 ADR 与 §5 流程，不要只凭本文件的摘要动手。
3. 首次搭建、环境变量、导出与公式等使用说明：见 [README.md](README.md)；部署、反向代理、迁移与备份见 [docs/03_部署与运维手册.md](docs/03_部署与运维手册.md)。

**本文件的准入标准**：只有会改变大多数任务行为的规则才写进来；一次性排查结论、临时兼容方案、产品细节写进 docs/01 或 docs/02。命令或端口变化时，在同一次改动内更新本文件。

## 1. 工作区

| 路径 | 包名 | 职责 | 关键栈 |
| --- | --- | --- | --- |
| `apps/web` | `@syncnote/web` | 前端 SPA | React 18、Vite、Tiptap v3、Tailwind 3 |
| `apps/server` | `@syncnote/server` | REST 业务服务（:3000，前缀 `/api/v1`） | NestJS 10、Prisma 5 |
| `apps/collab` | `@syncnote/collab` | 实时协同 WS（:1234） | Hocuspocus 2、Yjs、Redis |
| `packages/shared` | `@syncnote/shared` | 跨端枚举、DTO 与共享纯函数（权限判定等） | TypeScript |
| `packages/mcp-server` | `@syncnote/mcp-server` | 只读检索 MCP 服务 | MCP SDK |

要求 Node >= 20、pnpm 9；基础设施由根目录 `docker-compose.yml` 提供（PostgreSQL、Redis、MinIO、Meilisearch）。

## 2. 命令（在仓库根目录执行）

```bash
# 基础设施
docker compose up -d
docker compose down

# 安装与配置自检
pnpm install
pnpm preflight        # 检查 Node/pnpm、根 .env、生产密钥与 CORS

# 质量门禁
pnpm typecheck        # 全工作区 tsc --noEmit；至少跑受影响包
pnpm test             # 全工作区单测（server=Jest，其余=Vitest）
pnpm build

# 单文件测试
pnpm --filter @syncnote/server exec jest --runInBand test/auth/session.spec.ts
pnpm --filter @syncnote/web exec vitest run test/auth-session.spec.ts
pnpm --filter @syncnote/shared exec vitest run test/policy.spec.ts

# 需要真实 PostgreSQL/Redis/MinIO/Meilisearch，且 server 与 collab 已启动
pnpm test:smoke

# 数据库
pnpm --filter @syncnote/server db:generate
pnpm --filter @syncnote/server db:migrate -- --name <name>   # 改了 schema
pnpm --filter @syncnote/server db:deploy              # 应用现有迁移
pnpm --filter @syncnote/server db:starter user@example.org  # 给已有账号导入示例空间

# 开发服务（三个终端分别启动）
pnpm --filter @syncnote/server dev
pnpm --filter @syncnote/collab dev
pnpm --filter @syncnote/web dev
```

- 格式化用 `pnpm format`（Prettier，会写入文件）。仓库没有配置 ESLint，也没有 `lint` 脚本；不要把格式化或不存在 lint 当质量门禁。
- `pnpm test:e2e` 使用本机 Chrome 或 Chromium 访问已经启动的同源测试实例，默认地址为 `http://127.0.0.1:4173`。分享走查要求测试实例同时监听可信局域网（`pnpm --filter @syncnote/web preview --host 0.0.0.0`）。可通过 `E2E_BASE_URL`、`CHROME_PATH` 与 `E2E_REPORT` 指定入口、浏览器和报告路径。

## 3. 工作方式

1. **先看再写**：动手前读相关实现并查看 `git status`。工作区可能正有他人未提交的改动，禁止回滚、覆盖或“顺手重构”无关文件。
2. **最小闭环**：只改与任务相关的文件；不引入未接后端的假入口、假按钮或占位 TODO。缺后端就先补后端，或明确不做。
3. **契约先行**：新增或修改 REST、WebSocket、数据库字段、权限规则时，先更新 docs/02（必要时 docs/01），再改代码与 Prisma 迁移。
4. **类型单一来源**：跨端枚举与 DTO 只从 `packages/shared/src` 导入；禁止在 apps 内重复声明同名类型。
5. **权限单一实现**：REST 与 Collab 必须复用同一套权限解析器（收敛到 `packages/shared`，当前目标为 `policy.ts`）；接入前先确认调用方，禁止再新增平行副本。
6. **MCP 只读**：`packages/mcp-server` 不新增写入、管理或越权检索工具。
7. **配置单一真源**：只在仓库根目录维护 `.env`（server/collab 均优先读取根 `.env`，包内 `.env` 仅作本地兜底）。不提交 `.env`、密钥、token 或真实用户数据；新增配置项同步 `.env.example`（只放占位符）。生产密钥不得沿用开发默认值，生产 CORS 必须显式配置白名单。
8. **离线**：运行时不依赖公网 CDN，字体、样式、图标、KaTeX 全部随包本地化。
9. **验证后再汇报**：完成前跑受影响包的 `typecheck` 与相关测试；未运行或失败必须如实说明原因，不能用“应该没问题”代替证据。

## 4. 不可破坏的领域不变量

实现前读对应原文（括号内 BR 见 docs/01，ADR 与 § 见 docs/02）；这些规则不因局部实现方便而放宽。

1. **三层权限**（BR-02/03、ADR-03）：空间角色兜底 → 最近受限边界 ACL/创建者准入 → 子文档 ACL 覆盖 → 定稿锁正交拦截；受限边界沿树继承，移出边界必须由边界创建者/ACL 管理者执行并保持受限、复制边界白名单；无权资源统一返回 404，避免存在性探测；合法外链凭据对登录用户与匿名访客一视同仁。
2. **定稿锁**（BR-01、ADR-01）：锁定是业务治理态，不是并发控制；锁定期间拒绝正文、元数据、标签、移动、版本恢复与协同写入，仅授权主体可解。
3. **留痕脱敏**（BR-03/04、ADR-03）：版本快照与修改记录仅对具备 EDIT 及以上权限的内部成员可见，VIEWER 与外链访客不可见；匿名评论写入独立访客字段，严禁在 `user` 表伪造用户。
4. **排序与回收站**（BR-06、§5.1–5.2）：目录与收藏使用无冒号 Base-36 LexoRank，移动必须做成环校验；恢复文档时若原父级缺失或仍在回收站，自动归位空间根目录。
5. **前向版本恢复**（BR-05、ADR-02）：恢复生成 V(n+1)，先备份当前态，绝不删除中间快照；恢复后重置协同状态与 `collabRevision`，并通知客户端热刷新。
6. **附件生命周期**（BR-07、ADR-04、§5.3）：粉碎时清理附件关联，SHA-256 引用计数归零才删除对象存储文件；空间硬配额独立校验。

## 5. 完成定义（DoD）

- [ ] 功能闭环：入口、权限、持久化、异常路径均已接通，无占位与无效入口。
- [ ] `pnpm typecheck`（至少受影响包）通过。
- [ ] 相关单测与集成测试通过；依赖真实基础设施的用例已说明是否执行。
- [ ] 契约、模型或权限变化已同步 docs/01 或 docs/02。
- [ ] 无密钥入库、无公网 CDN、无重复的跨端类型或权限副本。
- [ ] 汇报包含：改动文件、执行的命令、真实结果、剩余风险。
