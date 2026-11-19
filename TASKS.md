# SyncNote 工程原子任务卡推进看板 (TASKS.md)

本文件是面向 Coding Agent 与开发者的**步进式执行看板**。
每次开发必须按顺序仅认领一个任务，严格遵循每个任务的“验收命令”与“完成标准（DoD）”，测试通过后将 `[ ]` 勾选为 `[x]`。

---

## 阶段一：基础设施与项目脚手架搭建 (Phase 1)

### [x] Task-01: Monorepo 目录结构与包依赖配置初始化
* **目标模块**：根目录与 `apps/*`, `packages/*`
* **设计参考**：`docs/02_系统设计文档.md` 第 1.1 节
* **任务内容**：
  1. 验证根目录 `pnpm-workspace.yaml`、`package.json` 与 `tsconfig.base.json`；
  2. 初始化 `apps/server`（NestJS）、`apps/collab`（Node.js/Hocuspocus）、`apps/web`（React+Vite）；
  3. 配置包间引用，使所有应用能正确解析 `@syncnote/shared`。
* **验收命令**：
  ```bash
  pnpm install && pnpm -r run build
  ```
* **DoD**：全工作区依赖成功安装，三大多包应用与公共包可同时编译通过。

---

### [x] Task-02: 启动底层依赖 Docker 容器集群并验证连通性
* **目标模块**：`docker-compose.yml`, `.env`
* **设计参考**：`docs/02_系统设计文档.md` 第 1.3 节
* **任务内容**：
  1. 根据 `.env.example` 复制生成 `.env`；
  2. 启动 Docker Compose 集群（PostgreSQL, Redis, MinIO, Meilisearch）；
  3. 确认 `minio-init` 容器成功自动创建 `syncnote-assets` 存储桶并退出；
  4. 编写轻量探测脚本验证 5432, 6379, 9000, 7700 端口健康检查全部为 healthy。
* **验收命令**：
  ```bash
  docker compose up -d && docker compose ps
  ```
* **DoD**：4 大核心容器全部处于 Healthy 状态，MinIO 存储桶自动创建完成。

---

### [x] Task-03: Prisma Schema 落地与首个数据库迁移生成
* **目标模块**：`apps/server/prisma/schema.prisma`
* **设计参考**：`docs/02_系统设计文档.md` 第 4.2 & 4.3 节
* **任务内容**：
  1. 将第 4.3 节修复后的 Prisma Schema 写入 `apps/server/prisma/schema.prisma`；
  2. 运行 `prisma validate` 校验 DSL 语法；
  3. 执行首个数据库迁移，物理生成 13 张数据基表与索引。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server prisma migrate dev --name init
  ```
* **DoD**：PostgreSQL 物理库成功创建 13 张表，无双引号转义错误，索引创建无遗漏。

---

### [x] Task-04: 构建与导出 `@syncnote/shared` 类型包
* **目标模块**：`packages/shared`
* **设计参考**：`docs/02_系统设计文档.md` 第 5 章 & `packages/shared/src/types.ts`
* **任务内容**：
  1. 确保 `packages/shared/src/types.ts` 导出 54 个 REST API 的全部 DTO、枚举与信封类型；
  2. 编译生成 `dist/` 类型声明；
  3. 编写简单单测验证类型定义可被正常引用。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/shared build && pnpm --filter @syncnote/shared typecheck
  ```
* **DoD**：类型包编译零警告，`dist/index.d.ts` 成功生成。

---

## 阶段二：用户认证与多租户工作空间 (Phase 2)

### [x] Task-05: NestJS 基础框架、全局异常过滤器与统一响应信封
* **目标模块**：`apps/server/src/common/`
* **设计参考**：`docs/02_系统设计文档.md` 第 5.1 节
* **任务内容**：
  1. 实现 `TransformInterceptor`，将控制器返回值统一包装为 `{ code: 0, message: "success", data, timestamp }`；
  2. 实现 `GlobalExceptionFilter`，捕获业务异常并转换为规范错误信封；
  3. 集成 Prisma 异常映射器，将 404, 409 准确转换。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/common/envelope.spec.ts
  ```
* **DoD**：所有 Controller 响应自动具有统一信封结构，异常抛出符合规范。

---

### [x] Task-06: 用户注册、加盐登录与 JWT 双 Token 鉴权中间件
* **目标模块**：`apps/server/src/modules/auth/`
* **设计参考**：`docs/01_需求分析文档.md` FR-01 & `docs/02_系统设计文档.md` 第 5.2 节 (API-01~05)
* **任务内容**：
  1. 实现密码 bcrypt 加盐散列与比对逻辑；
  2. 实现 `POST /api/v1/auth/register` 与 `POST /api/v1/auth/login`；
  3. 实现 JWT 双 Token 机制（Access 2h, Refresh 7d）及刷新端点 `/api/v1/auth/refresh`；
  4. 实现 `GET /api/v1/auth/me` 会话恢复接口；
  5. 编写 JwtAuthGuard 守卫。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/auth/auth.e2e-spec.ts
  ```
* **DoD**：覆盖注册、登录、Token 轮换、密文持久化及会话恢复全流程单元与 E2E 测试。

---

### [x] Task-07: 工作空间创建、Slug 唯一校验与生命周期管理
* **目标模块**：`apps/server/src/modules/workspace/`
* **设计参考**：`docs/01_需求分析文档.md` FR-02 & `docs/02_系统设计文档.md` 第 5.2 节 (API-06~10)
* **任务内容**：
  1. 实现 `POST /api/v1/workspaces`，创建者自动初始化为 `OWNER`；
  2. 实现 Slug 唯一性防重复校验；
  3. 实现 `GET /api/v1/workspaces`（当前用户所有空间）与 `GET /api/v1/workspaces/:wsId`；
  4. 实现 `PATCH /api/v1/workspaces/:wsId` 更新名称/图标；
  5. 实现 `DELETE /api/v1/workspaces/:wsId` 仅限 Owner 解散空间。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/workspace/workspace.spec.ts
  ```
* **DoD**：租户隔离逻辑严密，非 Owner 无法解散或重命名空间。

---

### [x] Task-08: 空间成员多角色管理 (Owner/Admin/Editor/Viewer) 与邀请移除
* **目标模块**：`apps/server/src/modules/workspace/`
* **设计参考**：`docs/01_需求分析文档.md` FR-02 & `docs/02_系统设计文档.md` (API-11~14)
* **任务内容**：
  1. 实现 `POST /workspaces/:wsId/members` 通过邮箱邀请；
  2. 实现 `GET /workspaces/:wsId/members` 列表查询；
  3. 实现 `PATCH /workspaces/:wsId/members/:mId` 调整角色；
  4. 实现 `DELETE /workspaces/:wsId/members/:mId` 移除成员；
  5. 编写空间 RBAC 权限装饰器 `@RequireWorkspaceRole(UserRole.ADMIN)`。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/workspace/members.spec.ts
  ```
* **DoD**：4 级空间角色鉴权守卫生效，低权限用户尝试修改成员被 403 拦截。

---

## 阶段三：树形目录、LexoRank 排序与回收站自愈 (Phase 3)

### [x] Task-09: LexoRank 单调排序引擎编写与高频插入单测验证
* **目标模块**：`apps/server/src/modules/tree/lexorank.service.ts`
* **设计参考**：`docs/02_系统设计文档.md` 第 6.1 节
* **任务内容**：
  1. 严格实现第 6.1 节中修复后的 Base-36 折半算法；
  2. 彻底杜绝 ASCII `:` 与数字倒错问题；
  3. 编写边缘单元测试：模拟在首位、末位及紧邻两节点之间连续插入 100 次，验证生成的权重字符串在 JavaScript `<` 和数据库 `ORDER BY rank ASC` 下严格单调递增。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/tree/lexorank.spec.ts
  ```
* **DoD**：单测连续折半 100 次无死循环、无权重倒错、无相同字符串。

---

### [x] Task-10: 页面树创建、物化路径计算与整树拉取 API
* **目标模块**：`apps/server/src/modules/document/`
* **设计参考**：`docs/01_需求分析文档.md` FR-03 & `docs/02_系统设计文档.md` (API-15~18)
* **任务内容**：
  1. 实现新建文档 `POST /api/v1/documents`，生成初始 `tree_path`（`/root/parent/self/`）；
  2. 实现 `GET /api/v1/workspaces/:wsId/tree`，通过物化路径快速在内存中组装无限嵌套树形 JSON；
  3. 实现 `GET /api/v1/documents/:docId` 正文元数据查询与 `PATCH /title` 标题更新。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/document/tree.spec.ts
  ```
* **DoD**：目录树接口 300ms 内返回并成功组装 100 个模拟节点的嵌套树结构。

---

### [x] Task-11: 目录树跨级拖拽迁移与防环校验 API
* **目标模块**：`apps/server/src/modules/document/`
* **设计参考**：`docs/02_系统设计文档.md` 第 6.1 节 & (API-19)
* **任务内容**：
  1. 实现 `PATCH /api/v1/documents/:docId/move` 路由；
  2. 实现防环校验：若目标父级 `tree_path` 包含当前节点 ID，立即抛出 400 异常；
  3. 校验工作空间一致性（禁止跨空间拖拽 `BR-05`）；
  4. 事务内调用 `LexoRankService` 计算新权重，并使用 SQL 批量前缀替换更新子孙节点 `tree_path`。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/document/move.spec.ts
  ```
* **DoD**：跨层级迁移子树前缀完全更新，环路挂载 100% 被拦截。

---

### [x] Task-12: 标签库 CRUD、个人收藏夹拖拽与回收站孤儿根自愈
* **目标模块**：`apps/server/src/modules/tag/`, `favorite/`, `trash/`
* **设计参考**：`docs/02_系统设计文档.md` 第 6.5 节 & (API-20~34)
* **任务内容**：
  1. 实现标签管理接口（API-25~30）；
  2. 实现收藏夹接口与拖拽重排接口 `PATCH /favorites/reorder`（API-31~34）；
  3. 实现父页面级联软删除；
  4. 实现文档恢复接口：原父灭失时触发**孤儿自愈**归位于根目录（API-21）；
  5. 实现管理员一键清空回收站 `DELETE /trash`（API-24）。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/document/tag-favorite-trash.spec.ts
  ```
* **DoD**：孤儿恢复自动平铺根目录，清空回收站级联清理彻底。

---

## 阶段四：富文本编辑器与 Yjs CRDT 实时协同网关 (Phase 4)

### [x] Task-13: Hocuspocus 协同服务搭建、WebSocket 握手与鉴权
* **目标模块**：`apps/collab/`
* **设计参考**：`docs/02_系统设计文档.md` 第 5.3 节
* **任务内容**：
  1. 搭建 Hocuspocus Server，监听 `:1234` 端口；
  2. 实现 `onAuthenticate` 钩子，解析握手 URL 中的 JWT，结合 PostgreSQL 验证 `docId` 访问权；
  3. 未授权连接抛出 4403 关闭码拒绝握手。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/collab test -- test/auth.spec.ts
  ```
* **DoD**：合法 Token 握手成功并建立房间，非法 Token 被即时切断。

---

### [x] Task-14: Yjs 二进制状态增量同步与 Awareness 光标广播
* **目标模块**：`apps/collab/`
* **设计参考**：`docs/01_需求分析文档.md` FR-06
* **任务内容**：
  1. 实现 Yjs CRDT 标准 SyncStep1 / SyncStep2 差量同步通道；
  2. 集成 Awareness 协议，实时广播客户端上报的光标坐标、选区范围及用户彩色头像；
  3. 客户端断开连接时自动清理 Awareness 状态。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/collab test -- test/crdt.spec.ts
  ```
* **DoD**：双客户端并发发送 Updates，状态向量正确合并，测试无丢字符。

---

### [x] Task-15: 协同编辑器 2s 防抖落盘与 ProseMirror AST/Markdown 序列化
* **目标模块**：`apps/collab/`
* **设计参考**：`docs/02_系统设计文档.md` 第 7.1 节
* **任务内容**：
  1. 实现 `onChange` 钩子，维护 2 秒防抖定时器；
  2. 停止输入 2 秒后，将 Y.Doc 内存状态转换为 ProseMirror JSONB（`content_ast`）与 Markdown 文本；
  3. 执行 Prisma 事务持久化写入 PostgreSQL，并向 Redis 发送变更信令。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/collab test -- test/persistence.spec.ts
  ```
* **DoD**：模拟连续输入，2 秒后数据库被写入且内容完全一致。

---

### [x] Task-16: 前端目录树组件与 Tiptap 富文本编辑器接入联调
* **目标模块**：`apps/web/`
* **设计参考**：`docs/01_需求分析文档.md` 第 3.1 节
* **任务内容**：
  1. 搭建 React 18 + Vite + Tailwind 基础界面骨架；
  2. 实现左侧侧边栏虚拟目录树渲染，支持单层折叠展开与拖拽指示线；
  3. 集成 Tiptap 编辑器内核与 HocuspocusProvider；
  4. 实现多人彩色光标渲染扩展。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/web build && pnpm --filter @syncnote/web test
  ```
* **DoD**：浏览器打开支持打字，双开窗口光标互相同步。

---

## 阶段五：排他锁、版本控制、权限门控与受控外链 (Phase 5)

### [x] Task-17: Redis 分布式租约锁（60s TTL）、20s 心跳与超时自愈
* **目标模块**：`apps/server/src/modules/lock/`
* **设计参考**：`docs/02_系统设计文档.md` 第 6.2 节 & (API-35~38)
* **任务内容**：
  1. 实现加锁端点 `POST /documents/:id/lock`（Redis `SET NX EX 60`）；
  2. 实现心跳续期端点 `POST /documents/:id/lock/heartbeat`（每 20s 续期至 60s）；
  3. 实现主动解锁端点与管理员强制解锁端点；
  4. 在 Redis Pub/Sub 广播 `DOC_LOCKED` / `DOC_UNLOCKED` 信令。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/lock/lock.spec.ts
  ```
* **DoD**：并发抢锁仅 1 人成功；模拟心跳停止 60 秒后锁自然释放，广播解锁信令。

---

### [x] Task-18: 历史版本快照生成、Myers Diff 差异比对与前向追加恢复
* **目标模块**：`apps/server/src/modules/version/`
* **设计参考**：`docs/02_系统设计文档.md` 第 6.3 节 & (API-39~43)
* **任务内容**：
  1. 实现手动里程碑打点 `POST /versions`；
  2. 集成 Myers Diff 算法，实现双版本比对接口 `GET /versions/diff`，输出增删片段；
  3. 实现版本前向恢复 `POST /versions/:vId/restore`：读取快照，覆写正文，单调生成 $V_{n+1}$ 快照；
  4. 广播 `VERSION_RESTORED_RESET` 信令。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/version/rollback.spec.ts
  ```
* **DoD**：回滚后版本号单调加 1，历史快照未减少，Diff 比对准确标出差异。

---

### [x] Task-19: 三级权限判定守卫 (`DocumentPermissionGuard`) 与树形门控
* **目标模块**：`apps/server/src/guards/document-permission.guard.ts`
* **设计参考**：`docs/02_系统设计文档.md` 第 6.4 节 & (API-48~49)
* **任务内容**：
  1. 严格实现第 6.4 节重构后的 `DocumentPermissionGuard`；
  2. 自底向上就近匹配祖先受限节点的 ACL 白名单；
  3. 确保 Owner 永远具备特权，未授权用户访问独立受限页面统一返回 404；
  4. 编写全场景测试用例（覆盖空间继承、树形阻断、白名单特批）。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/guards/permission.spec.ts
  ```
* **DoD**：三级权限判定矩阵单测 100% 通过，无跨租户或父级穿透漏洞。

---

### [x] Task-20: 受控外链分享（密码加盐/时效/防导出）与访客免注册查阅
* **目标模块**：`apps/server/src/modules/share/`
* **设计参考**：`docs/02_系统设计文档.md` 第 7.4 节 & (API-50~54)
* **任务内容**：
  1. 实现分享签发接口 `POST /shares`，生成高随机熵短码，bcrypt 加密密码；
  2. 实现已签发外链列表查询与手动吊销接口（API-51~52）；
  3. 实现访客免登录读取元数据与密码验证接口 `POST /shares/:token/verify`；
  4. 集成 IP 频控限流：连续 5 次输错密码封禁 IP 15 分钟；
  5. 验证已登录用户携带分享凭证时正常查阅（验证已修复 `!userId` 漏洞）。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/share/share.spec.ts
  ```
* **DoD**：登录用户与未登录访客均可安全访问外链，密码防爆破频控生效。

---

## 阶段六：存储、全文检索、导出与端到端验收 (Phase 6)

### [x] Task-21: MinIO S3 预签名直传、SHA-256 秒传去重与附件管理
* **目标模块**：`apps/server/src/modules/attachment/`
* **设计参考**：`docs/02_系统设计文档.md` 第 5.2 节 (API-55~59)
* **任务内容**：
  1. 实现 `POST /attachments/presign-upload`，先比对 SHA-256，命中则秒传；
  2. 未命中调用 MinIO Client 生成临时 PUT 预签名 URL（有效期 10 分钟）；
  3. 实现上传确认 `POST /confirm` 与文档已挂载附件列表查询/删除；
  4. 限制单文件尺寸 $\le 100\text{MB}$。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/attachment/presign.spec.ts
  ```
* **DoD**：同哈希文件上传即时返回秒传，真实二进制文件成功直传至 MinIO 桶。

---

### [x] Task-22: Meilisearch 中文分词全文检索与 ACL 安全过滤同步
* **目标模块**：`apps/server/src/modules/search/`
* **设计参考**：`docs/01_需求分析文档.md` FR-16 & `docs/02_系统设计文档.md` (API-60)
* **任务内容**：
  1. 初始化 Meilisearch `documents` 索引与可搜索属性；
  2. 监听文档保存事件，异步将最新正文与 ACL 白名单推送到 Meilisearch；
  3. 实现 `GET /workspaces/:wsId/search`，检索时强制附加 `is_deleted = false` 及 ACL 白名单过滤；
  4. 主库对命中 ID 列表二次防脏读校验。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/search/search.spec.ts
  ```
* **DoD**：检索输入中文关键词返回高亮正文，受限与回收站文档绝对不可搜出。

---

### [x] Task-23: 文档行内划词批注锚定与多格式离线导出 (md/pdf/html)
* **目标模块**：`apps/server/src/modules/comment/`, `export/`
* **设计参考**：`docs/01_需求分析文档.md` FR-10, FR-18 & (API-44~47, 61)
* **任务内容**：
  1. 实现正文划词批注接口与楼中楼回复、解决状态切换；
  2. 实现纯本地多格式离线导出接口 `GET /documents/:docId/export?format=...`；
  3. 外链分享若开启“禁止导出”，强制拦截导出调用。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/export/export.spec.ts
  ```
* **DoD**：成功生成合法 Markdown 与 HTML 下载流，批注可正常锚定与解决。

---

### [x] Task-24: 端到端自动化集成测试、全链路冒烟与结题验收
* **目标模块**：全工程
* **设计参考**：`docs/01_需求分析文档.md` 第 8 章 & `CLAUDE.md`
* **任务内容**：
  1. 运行全仓库类型检查（`pnpm typecheck`），保证 0 报错；
  2. 运行前后端全量单元测试与 E2E 冒烟测试；
  3. 验证 19 个业务需求（FR-01 ~ FR-19）与 9 条业务规则（BR-01 ~ BR-09）全部闭环；
  4. 启动前后端服务，完成一次完整的“注册 -> 建空间 -> 新建树 -> 多人实时协同 -> 加锁定稿 -> 导出”全流程闭环演示。
* **验收命令**：
  ```bash
  pnpm test && pnpm typecheck && pnpm build
  ```
* **DoD**：全工程编译打包通过，测试全部绿灯，无残留 TODO 与悬空接口。

---

## 阶段七：系统级治理中枢、页面容器化与全景层级演进 (Phase 7)

### [x] Task-25: 个人资料与安全凭证管理 (Profile & Security Settings)
* **目标模块**：`apps/server/src/modules/auth/`, `apps/web/src/services/apiClient.ts`, `apps/web/src/components/Settings/tabs/`
* **设计参考**：`docs/01_需求分析文档.md` FR-01 & 系统层级重构设计方案
* **任务内容**：
  1. 后端实现 `PATCH /api/v1/auth/profile`，支持当前登录用户更新 `username` 与 `avatarUrl`；
  2. 后端实现 `POST /api/v1/auth/password`，校验旧密码并加密存储新密码（需满足 8 位以上安全校验）；
  3. `apiClient.ts` 接入上述两个接口并完成 Token 拦截器测试；
  4. 编写 `ProfileSettings.tsx` 与 `SecuritySettings.tsx` 表单组件，提供即时保存提示与修改密码安全确认。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/server test -- test/auth/profile-security.spec.ts && pnpm typecheck
  ```
* **DoD**：接口单元测试全覆盖，密码修改能阻断错误旧密与不合规新密，类型检查 0 报错。

---

### [x] Task-26: 工作空间通用属性管理与多 Tab 统一设置中心 (Unified SettingsModal)
* **目标模块**：`apps/web/src/components/Settings/`, `apps/web/src/App.tsx`
* **设计参考**：系统层级重构设计方案第 5.2 节
* **任务内容**：
  1. `apiClient.ts` 补齐 `updateWorkspace(wsId, dto)` 与 `deleteWorkspace(wsId)` 方法，打通已有后端路由；
  2. 开发 `SettingsModal.tsx` 主容器组件，支持左侧双域 Tab 切换（个人账户域 + 空间管理域）与平滑响应式弹窗；
  3. 开发 `WorkspaceGeneral.tsx` 面板：支持重命名空间、修改 Slug、更换空间 Emoji 图标及解散空间二次确认；
  4. 重构平移现有 `MembersModal` 进入设置中心成为 `MemberMatrix.tsx` 面板；
  5. 将 `App.tsx` 右上角设置齿轮按钮绑定为打开 `SettingsModal`，彻底消除仅弹成员窗的临时代码。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/web test && pnpm typecheck && pnpm build
  ```
* **DoD**：设置中心所有 Tab 自由切换无闪烁，修改空间信息即时响应更新，全仓构建无报错。

---

### [x] Task-27: 全局操作审计日志控制台与存储用量仪表盘 (Audit Log & Storage View)
* **目标模块**：`apps/web/src/components/Settings/tabs/`, `apps/server/src/modules/audit/`, `attachment/`
* **设计参考**：系统层级重构设计方案第 5.2 节
* **任务内容**：
  1. `apiClient.ts` 对接已有后端 `GET /api/v1/workspaces/:wsId/audit-logs`（支持分页与按 action 筛选）；
  2. 开发 `AuditLogConsole.tsx` 面板：以企业级数据表格展示时间、操作者头像、事件类型（LOCK, SHARE, ROLLBACK 等）、目标页面与客户端 IP，支持导出 CSV；
  3. 后端提供或计算工作空间累计附件存储占用与大文件统计接口；
  4. 开发 `StorageQuotaView.tsx` 面板：可视化呈现 MinIO 存储使用率进度条及附件列表。
* **验收命令**：
  ```bash
  pnpm test && pnpm typecheck
  ```
* **DoD**：审计日志分页与筛选过滤正常运作，存储用量精准计算，全量测试保持绿灯。

---

### [x] Task-28: 页面门面（Emoji/Cover）全链路持久化与目录树视觉联动
* **目标模块**：`apps/web/src/components/Editor/CollabEditor.tsx`, `apps/web/src/components/Tree/DirectoryTree.tsx`, `apps/server/`
* **设计参考**：系统层级重构设计方案第 5.1 节
* **任务内容**：
  1. 梳理文档元数据规范：将 `icon` 与 `coverGradient` 纳入 Yjs 顶层元数据或 `contentAst.meta` 持久化协议；
  2. 修复 `CollabEditor` 中切换文档或刷新页面导致 Emoji / Cover 重置的严重缺陷；
  3. 改造 `DirectoryTree.tsx` 节点渲染器：优先呈现文档自定义 Emoji，告别硬编码的统一灰色文件图标；
  4. 保证标题修改与图标修改实时同步广播至协同各端与左侧侧边栏。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/web test && pnpm typecheck
  ```
* **DoD**：刷新页面后自定义图标与封面 100% 保持，左侧树图标动态联动展示。

---

### [x] Task-29: 全路径动态面包屑导航与子页面聚合卡片网格 (Sub-page Gallery)
* **目标模块**：`apps/web/src/components/Editor/CollabEditor.tsx`, `SubpageGallery.tsx`
* **设计参考**：系统层级重构设计方案第 5.3 节
* **任务内容**：
  1. 重写 `CollabEditor` 面包屑逻辑：解析文档物化路径 `treePath`，从 `kbStore` 极速还原多级祖先标题链路；
  2. 面包屑每一级支持点击直达祖先文档；
  3. 开发 `<SubpageGallery />` 组件并嵌入编辑器正文下方：自动检索当前页面的直接子节点；
  4. 卡片网格展示子页面的 Emoji、标题、最后更新者与更新时间，并提供“快速新建子页面”卡片。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/web test && pnpm typecheck && pnpm build
  ```
* **DoD**：深层嵌套文档面包屑全路径正确显示，父页面能一览并跳转所有子页面卡片。

---

### [x] Task-30: 空间中枢工作台 (Workspace Home Dashboard) 重塑
* **目标模块**：`apps/web/src/components/Dashboard/`, `apps/web/src/App.tsx`
* **设计参考**：系统层级重构设计方案第 5.3 节
* **任务内容**：
  1. 废除未选中文档时 `App.tsx` 的静态简陋占位符，构建全新的 `WorkspaceDashboard.tsx` 页面；
  2. 展示顶部欢迎横幅与快捷统计卡片（文档总数、团队成员、活跃协同者、存储用量）；
  3. 聚合常驻置顶区：直接渲染当前用户的收藏夹卡片（`favorites`）；
  4. 聚合“最近编辑活跃流”（基于 `updatedAt` 倒序的前 6 篇文档卡片，带更新者头像）；
  5. 提供“一键新建根知识库”快捷动作。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/web test && pnpm typecheck && pnpm build
  ```
* **DoD**：空间主页内容丰富饱满，卡片点击即秒开对应文档，彻底消除“空荡荡的一层编辑页”体验。

---

### [x] Task-31: 逻辑知识库分组隔离与 Phase 7 全链路验收核对
* **目标模块**：全工程
* **设计参考**：`docs/01_需求分析文档.md` & `AGENTS.md`
* **任务内容**：
  1. 侧边栏支持将根页面识别为“知识库（Wiki）”，提供分组折叠与私有草稿箱视觉隔离；
  2. 运行 `pnpm typecheck` 验证全仓库 0 类型报错；
  3. 运行全量单元测试与端到端回归测试，确保新功能无破坏性退化；
  4. 按照验收标准逐项核对 Task-25 ~ Task-31 的 DoD 与功能闭环。
* **验收命令**：
  ```bash
  pnpm test && pnpm typecheck && pnpm build
  ```
* **DoD**：全工程编译打包通过，测试全部绿灯通过，Task-25 ~ Task-31 全部闭环核对通过。

---

## 阶段八：富媒体表现力闭环与科学排版系统 (Phase 8)

### [x] Task-32: 正文拖拽图文混排与 MinIO S3 预签名直传/秒传打通
* **目标模块**：`apps/web/src/components/Editor/CollabEditor.tsx`, `apps/web/src/services/apiClient.ts`, `apps/collab/src/serializer.ts`, `apps/server/src/modules/export/export.service.ts`
* **设计参考**：`docs/01_需求分析文档.md` UC-08 & `docs/02_系统设计文档.md` (API-56, API-57)
* **任务内容**：
  1. `apps/web` 安装 `@tiptap/extension-image` 并挂载至编辑器 extensions；
  2. 在 `apiClient.ts` 中封装 `uploadImagePipeline(file: File, docId: string)`：计算 SHA-256，调用 `presignUpload`（API-56），秒传直接复用，未命中则 PUT 直传 MinIO 并 `confirmUpload`（API-57）；
  3. 在 `CollabEditor.tsx` 实现拖拽（Drop）与粘贴（Paste）拦截，在光标处插入占位骨架并在上传完成后原子化替换为 Image 节点；
  4. Slash 指令增加 `/image` 动作；
  5. 在 `apps/collab/src/serializer.ts` 与 `apps/server/src/modules/export/export.service.ts` 中补齐 `image` AST 节点与 Markdown `![alt](url)` 的双向序列化与 HTML/PDF 导出。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/web test && pnpm typecheck && pnpm build
  ```
* **DoD**：本地图片拖拽/粘贴成功秒传或直传 MinIO 并内嵌渲染，Yjs 协同端即时同步，Markdown/HTML 导出保留图片。

---

### [x] Task-33: KaTeX 科学公式系统接入与全链路离线导出转译 (已由 PR #2 完成并合并)
* **目标模块**：`apps/web/src/components/Editor/formula.ts`, `FormulaExtension.ts`, `FormulaText.tsx`, `apps/collab/test/persistence.spec.ts`
* **设计参考**：PR #2 (commit `061483b` / `41ac8f9`)
* **任务内容**：
  1. `apps/web` 安装 `katex` 与 `@types/katex`；
  2. 实现 `formula.ts` 与 `FormulaExtension.ts`，支持行内公式 `$formula$` 与独立块级公式 `$$formula$$` 实时渲染；
  3. 支持点击公式编辑 LaTeX 源码，失焦后即时重新渲染；
  4. Slash 指令增加行内与独立公式快捷模板；
  5. 分享页 `PublicSharePage.tsx` 与版本比对 `VersionDrawer.tsx` 同步支持公式渲染，Yjs 协同增量持久化完整保留 LaTeX 源码。
* **验收命令**：
  ```bash
  pnpm test && pnpm typecheck && pnpm build
  ```
* **DoD**：行内与独立块公式渲染精美无冲突，测试全绿，Yjs 协同同步无误。

---

### [x] Task-34: 核心块级表达力增强（Callout 提示框、代码语法高亮与 Slash 指令扩充）
* **目标模块**：`apps/web/src/components/Editor/CollabEditor.tsx`, `apps/web/src/components/Editor/extensions/`
* **设计参考**：轨道 A 实施计划 Task-34
* **任务内容**：
  1. 封装 Callout 提示块组件（支持 4 种语义风格：Info, Success, Warning, Danger 及自定义 Emoji）；
  2. 引入 `@tiptap/extension-code-block-lowlight` 与 `lowlight`，支持常用编程语言语法高亮与一键复制；
  3. Slash 指令全量扩充（`/callout`, `/code`, `/image`, `/math`）；
  4. 全链路序列化、导出与 Myers Diff 比对回归。
* **验收命令**：
  ```bash
  pnpm test && pnpm typecheck && pnpm build
  ```
* **DoD**：Callout 与代码高亮交互完善，Slash 菜单扩充齐备，全仓测试全绿。

---

### [x] Task-36: 标准 Model Context Protocol (MCP) 服务端与外部 AI 协同协议
* **目标模块**：`packages/mcp-server/src/client.ts`, `packages/mcp-server/src/server.ts`, `packages/mcp-server/src/tools.ts`, `packages/mcp-server/test/mcp.spec.ts`
* **设计参考**：Task-36 规范定义与系统设计文档 API-60 / 排他锁 / 目录树规范
* **任务内容**：
  1. 在 `packages/mcp-server` 基于 `@modelcontextprotocol/sdk` 构建标准 Model Context Protocol (MCP) 服务端；
  2. 实现六大核心工具：
     - `list_workspaces`：获取可访问的工作空间列表；
     - `get_page_tree`：获取指定工作空间的多级页面树与文档结构；
     - `read_document`：读取单篇文档正文（Markdown 与 AST）及元数据；
     - `acquire_lease_lock`：申请 60s 分布式 Redis 独占租约锁；
     - `release_lease_lock`：释放文档独占租约锁；
     - `search_workspace`：工作空间全文分词与 ACL 检索；
  3. 通过 Bearer Token 鉴权无缝对接 SyncNote 后端 RESTful API 并支持标准响应解包与错误熔断；
  4. 编写 `packages/mcp-server/test/mcp.spec.ts` 完整单元测试用例，覆盖全部 6 种工具的正常调用、异常熔断、参数校验与鉴权传播。
* **验收命令**：
  ```bash
  pnpm --filter @syncnote/mcp-server test && pnpm --filter @syncnote/mcp-server typecheck
  ```
* **DoD**：全量 MCP 核心工具完备无遗漏，单元测试全部通过，类型检查 0 报错。

---

## 阶段八：V1.5 协同深化与产品进化 (Phase 8 - Collaboration Deepening)

### [x] Task-37: 基于 ProseMirror Mark 的行内划词批注与悬浮讨论流
* **目标模块**：`apps/web/src/components/Editor/extensions/CommentExtension.ts`, `apps/web/src/components/Editor/CollabEditor.tsx`, `apps/web/src/services/knowledgeBaseStore.ts`, `apps/web/test/inline-comment.spec.ts`
* **设计参考**：产研设三方对齐纪要与系统设计文档 TBL-08 `anchor_mark_id` 规范
* **任务内容**：
  1. 封装 `CommentMark` Tiptap 扩展，支持绑定唯一 `commentId`（`anchorMarkId`）与 `isResolved` 属性；
  2. 在选区浮动工具栏提供“批注”操作，触发悬浮式“添加划词批注”PopOver 卡片，呈现引用文本并支持快捷键提交；
  3. 选中文本即时应用琥珀色下划线与柔和底色高亮（`.syncnote-comment-mark`）；
  4. 点击批注高亮即刻弹出伴随式悬浮讨论卡片（Floating Comment Thread Card），支持展示作者头像、评论正文、相对时间、楼中楼回复输入及“标记已解决”状态切换；
  5. 在 `knowledgeBaseStore` 与 `apiClient` 补充离线与浏览器环境错误（`Failed to fetch`）降级韧性保障；
  6. 编写完整的 Vitest 自动化单元与集成测试套件。
* **验收命令**：
  ```bash
  pnpm test && pnpm typecheck && pnpm build
  ```
* **DoD**：全仓 507 项自动化测试 100% 全绿，TypeScript 零错误，无头真机浏览器端到端实测完全闭环。

---

### [x] Task-38: 本地真实服务功能回归与缺陷修复
* **范围**：按用户本次要求检查多项功能，在一个回归任务中修复复现的问题。
* **内容**：协同锁定与撤权、版本恢复与重连隔离、并发快照、私人页面与拖拽排序、附件确认和可见性、管理员检索隔离、安全高亮、审计、中文导出、外链评论、光标及浏览器草稿持久化。
* **验收**：`pnpm typecheck`、`pnpm test`（516 项）、`pnpm build`、`pnpm test:smoke`（23 项真实服务场景）通过；完成浏览器检查和中文长文导出检查。
* **边界**：本任务不代表全部需求、富媒体导出保真、多网关同步及量化性能指标已验收，未完成项见 `docs/功能测试与修复报告.md`。


### [x] Task-39: 前端视觉与响应式布局优化
* **范围**：登录页、工作空间概览、侧边栏、文档编辑器及设置与常用弹窗。
* **内容**：统一暖白与松绿色视觉、品牌图标、排版与间距；重排工作台统计、收藏、知识库与最近编辑；优化纸张式编辑画布；小屏使用侧栏抽屉和横向设置导航，保留现有业务操作。
* **验收**：`pnpm typecheck`、`pnpm --filter @syncnote/web test`（110 项）、`pnpm build` 通过；浏览器检查桌面与 390px 手机布局、登录、文档打开和设置弹窗。
