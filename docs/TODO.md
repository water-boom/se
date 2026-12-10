# Noter 项目待办事项清单（TODO）

> 唯一需求与设计真源：[01_需求规格说明书.md](./01_需求规格说明书.md)、[02_系统设计与重构规范.md](./02_系统设计与重构规范.md)、[AGENTS.md](../AGENTS.md)。  
> 维度标签：`[安全]` 权限与密钥边界 · `[完整性]` 数据一致性与核心闭环 · `[多端]` 跨端/响应式/多环境兼容 · `[封装]` 共享抽象与模块边界 · `[功能]` 需求细项补齐 · `[交付]` 测试/CI/部署/清理。

---

## 0. 待确认口径与接口约定

### 产品与权限口径

1. **文档导出格式口径**：[`ExportService`](../apps/server/src/modules/export/export.service.ts#L109-L160) 目前已实现服务端 `markdown|html|pdf|docx` 四格式导出，而 [01_需求规格说明书.md](./01_需求规格说明书.md#L157) 与 [02_系统设计与重构规范.md](./02_系统设计与重构规范.md#L168) 写的是“REST 导 `md|html` + 浏览器打印级 PDF”。需确定是**保留服务端四格式并同步更新文档**，还是**按文档收口**（前端 `@media print` 样式建议均补充）。
2. **空间信息修改权限**：[`WorkspaceService.update`](../apps/server/src/modules/workspace/workspace.service.ts#L147) 目前限制仅 `OWNER` 可修改空间信息，而 [02_系统设计与重构规范.md](./02_系统设计与重构规范.md#L140) 标注为 `ADMIN`+。需确定是**放宽至 `ADMIN`+**，还是**维持仅 `OWNER` 并更新设计表**。
3. **团队知识库增量范围裁定**：
   - **第一阶段（仅客户端交互重构，立即可做）**：启用门户首页默认落地、挂载 `SubpageGallery`、阅读/编辑态切换、上下篇导航、去“手稿”文案、显性化附件/锁/版本入口、预置模板创建与本地二次检索筛选。
   - **第二阶段（需改 Schema/API，按验收重心取舍并先同步 `docs/01` 与 `docs/02`）**：
     - 候选 A：目录级外链发布（帮助中心模式，`includeChildren` + 子树导航）；
     - 候选 B：空间共享文件资料库一级入口 & 空间级自定义模板持久化；
     - 候选 C：Meilisearch 多维过滤与跨空间检索、文档核验有效期、轻量阅读统计与动态水印；
   - **明确裁剪边界（不纳入本轮）**：双向链接图谱、草稿-审批-发布双态隔离流、部门组织架构树、PDF/图片 OCR、站内 Embedding/RAG 问答（AI 维持 `packages/mcp-server` 只读协议接入）。

### 跨模块技术约定

| 模块域                                   | 涵盖路径                                                                                                                                              | 对外/跨模块契约说明                                                                                                                                                                                                                                                                          |
| :--------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **一、服务端、协同引擎与基础设施**       | `packages/shared/`、`packages/mcp-server/`、`apps/collab/`、`apps/server/`、`scripts/preflight.mjs`、`docker-compose.yml`、`.github/workflows/ci.yml` | 先行在 `packages/shared` 导出 `isExpiringAttachmentUrl`、AST→MD 提取函数与 Base-36 LexoRank helper；`AuditController` 约定使用 `startAt` / `endAt`（ISO-8601）查询参数；`S-P0-4` 支撑模板正文入库；第二阶段知识库扩展（`S-KB-*`）实施前需先冻结 Schema、外链子树、多维搜索参数与共享文件契约 |
| **二、Web 客户端、外链页面与端到端交互** | `apps/web/`、`scripts/e2e-browser-walkthrough.mjs`                                                                                                    | 复用 `@syncnote/shared` 导出的纯函数（不另起重复实现）；审计时间筛选对接 `startAt` / `endAt`；第一阶段知识库重构（`W-KB-1` ~ `W-KB-4`）直接基于现有接口落地；第二阶段联调项（`W-KB-5`）待 `docs/02` 与后端 `S-KB-*` 契约冻结后接入                                                           |

---

## 1. 服务端、协同引擎与基础设施

> 范围：`packages/shared/`、`packages/mcp-server/`、`apps/collab/`、`apps/server/`、`scripts/preflight.mjs`、`docker-compose.yml`、`.github/`。

### P0 · 数据一致性、安全边界与跨端握手

- [ ] **S-P0-1 `[完整性]` `[多端]` 修复定稿锁竞态导致协同编辑静默丢失（`I3`）**
  - **问题定位**：[`.audit/poc-i3.spec.ts`](../.audit/poc-i3.spec.ts#L1-L100) 已复现。防抖窗口（2000ms）内已接收的内存增量，在文档加锁后触发防抖落库或 `SIGTERM` 停机刷新时，[`PersistenceManager.saveDocument`](../apps/collab/src/persistence.ts#L142-L145) 事务检测到 `is_locked = true` 后静默返回 `false`，[`onStoreDocument`](../apps/collab/src/index.ts#L397) 与 [`gracefulShutdownCollabServer`](../apps/collab/src/index.ts#L423-L438) 不再持久化也不抛错通知，导致重启或重连后修改静默丢失。
  - **改动要求**：确保加锁前刷盘协同房间的待落盘状态，或对锁定发生前已进入协同内存的增量完成安全提交（并在不可落盘时显式向客户端发送失败事件，不得静默吞掉）；将回归用例沉淀至 `apps/collab/test/`。
  - **验收**：`pnpm --filter @syncnote/collab test` 覆盖“加锁前防抖未落库 + `SIGTERM` 刷新不丢写”且通过。

- [ ] **S-P0-2 `[安全]` `[多端]` 修复 `apps/collab` 未读取 `JWT_SHARE_SECRET`**
  - **问题定位**：[`resolveJwtSecret`](../apps/collab/src/auth.ts#L39-L48) 与 [`verifyJwtToken`](../apps/collab/src/auth.ts#L127-L143) 仅读取 `JWT_ACCESS_SECRET`，忽略 `JWT_SHARE_SECRET`。生产环境配置独立外链密钥时，外链 WebSocket 握手会失败。
  - **改动要求**：按 token 类型或密钥校验逻辑支持 `JWT_SHARE_SECRET`（未单独配置时回落 `JWT_ACCESS_SECRET`），并在 `NODE_ENV=production` 时执行强密钥校验。
  - **验收**：`apps/collab/test/auth.spec.ts` 新增独立 `JWT_SHARE_SECRET` 验签通过与错误密钥拒绝用例。

- [ ] **S-P0-3 `[安全]` 修正 `apps/collab` 鉴权顺序与无 `control` 分支的锁检查**
  - **问题定位**：
    1. [`onAuthenticate`](../apps/collab/src/index.ts#L308-L331) 在 `checkDocAccess` 之前比对 `collabRevision` 并抛出 `4409 DOCUMENT_RESTORED`，会向无权访客泄漏文档存在性与重置状态（违背 `BR-02` 防探测）。
    2. [`beforeHandleMessage`](../apps/collab/src/index.ts#L359-L377) 在 `control` 未初始化时的兜底分支仅校验会话与外链，未校验 `isLocked`。
  - **改动要求**：将 `checkDocAccess` 提前至 `collabRevision` 比对之前；确保 `beforeHandleMessage` 在任何分支均校验 `isLocked` 与只读态。
  - **验收**：无权用户携带任意 `revision` 连接均返回 `4403`（不触发 `4409`）；无 `control` 模式下锁定文档的写入帧被拦截。

- [ ] **S-P0-4 `[完整性]` `[封装]` 修复 `DocumentService.create` 带 `initialAst` 时 `contentMd` 恒为空**
  - **问题定位**：[`DocumentService.create`](../apps/server/src/modules/document/document.service.ts#L57-L58) 生成了 `contentAst` 但硬编码 `const contentMd = ''`，导致新文档首版快照、Meilisearch 全文索引与导出在协同落盘前缺少内容。
  - **改动要求**：使用统一的 AST → Markdown 提取纯函数填充初始 `contentMd`。
  - **验收**：带 `initialAst` 创建文档后，数据库 `document.contentMd`、`documentVersion` v1 及导出结果均包含对应正文。

- [ ] **S-P0-5 `[安全]` 附件直传票据权限降级拦截 & 生产预检补齐 `JWT_SHARE_SECRET`**
  - **问题定位**：
    1. [`uploadContentByTicket`](../apps/server/src/modules/attachment/attachment.service.ts#L496-L502) 仅判断 `permission === DocPermission.NONE`，已降级为 `READ` / `VIEWER` 的用户仍可凭未过期票据上传。
    2. [`scripts/preflight.mjs`](../scripts/preflight.mjs#L88-L96) 在 `NODE_ENV=production` 下未校验 `JWT_SHARE_SECRET`。
  - **改动要求**：`uploadContentByTicket` 须校验文档写权限（非 `NONE` 且非 `READ`）与空间可写权限（非 `VIEWER`）；`preflight.mjs` 在生产模式下校验 `JWT_SHARE_SECRET` 非默认值且长度 `>= 32`。

### P1 · 跨端共享封装与后端缺陷收敛

- [ ] **S-P1-1 `[封装]` `[多端]` 将跨端纯函数收敛到 `packages/shared`**
  - **问题定位**：[`packages/shared/src/index.ts`](../packages/shared/src/index.ts#L1-L2) 当前仅导出 `types` 与 `policy`。Web 端 [`attachmentUrlCache.ts`](../apps/web/src/services/attachmentUrlCache.ts#L12-L24) 已支持识别 `ticket=` 与 `/attachments/:id/content`，但协同端 [`serializer.ts`](../apps/collab/src/serializer.ts#L3-L25) 的 `isExpiringPresignedUrl` 未同步更新；此外 AST ↔ Markdown 与无冒号 Base-36 LexoRank 校验/生成也分散在多端。
  - **改动要求**：
    1. 抽取统一的 `isExpiringAttachmentUrl`（覆盖 `ticket=`、`/attachments/:id/content`、`attachment://` 与 S3 签名参数）到 `packages/shared`，并在 `apps/collab` 完成替换。
    2. 抽取 AST → Markdown 纯函数与无冒号 Base-36 LexoRank 校验/生成 helper 到 `packages/shared`，供 `DocumentService`、`ExportService`、`Collab` 及客户端共用。
  - **验收**：`pnpm --filter @syncnote/shared build && pnpm --filter @syncnote/shared test` 通过。

- [ ] **S-P1-2 `[完整性]` 修正空间容量统计口径 & 删空间 Redis 键前缀**
  - **问题定位**：
    1. [`getWorkspaceStorageStats`](../apps/server/src/modules/attachment/attachment.service.ts#L739-L747) 先按读取权限过滤附件再统计 `totalBytes`，导致非 `OWNER` 的 `ADMIN` 看到的已用容量低于真实硬配额。
    2. [`WorkspaceService.remove`](../apps/server/src/modules/workspace/workspace.service.ts#L240) 清理的 Redis 键为 `collab:saved:${id}`，而 Collab 实际键前缀为 `collab:saved_state:`。
  - **改动要求**：容量统计对管理员按空间真实有效附件全量统计（明细列表保持安全边界）；Redis 键前缀统一修正为 `collab:saved_state:`。

- [ ] **S-P1-3 `[封装]` `[功能]` 后端服务边界收敛、审计时间筛选与 MCP 清理**
  - **改动要求**：
    1. `AttachmentService` 审计写入统一改走 `AuditService.recordLog`（确保留存 `details.documentTitle`）。
    2. 收敛 `DocumentPermissionGuard`、`ShareService`、`JwtStrategy` 重复的受限祖先查询为单一公共 helper。
    3. `WorkspaceController.create` 显式拦截外链访客 token，不再依赖数据库外键报错兜底。
    4. `AuditController`（及 `AuditService`）补齐全局审计日志的时间范围查询参数（`startAt` / `endAt`，ISO-8601），支持 `FR-09`。
    5. [`packages/mcp-server/src/types.ts`](../packages/mcp-server/src/types.ts#L5) 移除已下线的 `LockDocumentResponse` 导出。
    6. 按第 0 节拍板结果统一 [`WorkspaceService.update`](../apps/server/src/modules/workspace/workspace.service.ts#L147) 权限（`ADMIN+` 或 `OWNER`）。

### P2 · 容器联调与 CI 门禁

- [ ] **S-P2-1 `[交付]` 锁定镜像版本 & 跑通真实基础设施 `test:smoke`**
  - [`docker-compose.yml`](../docker-compose.yml#L36) 中 `minio` 与 `minio-init` 锁定具体的 `pgsty/silo` 版本标签，替代 `:latest`。
  - 启动 Docker 服务，执行 `pnpm --filter @syncnote/server db:deploy` 与 `pnpm test:smoke`，验证 20 客户端协同、定稿锁持久化、代理直传/Range 下载、引用计数 GC 与权限隔离。

- [ ] **S-P2-2 `[交付]` 补全 CI 容器集成测试与生产预检**
  - 更新 [`.github/workflows/ci.yml`](../.github/workflows/ci.yml#L35-L54)：增加 `NODE_ENV=production` 示例配置校验步骤，以及带 PostgreSQL / Redis / MinIO / Meilisearch 服务容器的 `pnpm test:smoke` Job。

### P2 · 团队知识库增量扩展（按第 0 节裁定后实施，契约先行）

- [ ] **S-KB-1 `[功能]` `[安全]` 目录级外链发布支持（帮助中心模式）**
  - **问题定位**：[`ShareController`](../apps/server/src/modules/share/share.controller.ts#L26-L33) 与 [`DocumentShare`](../apps/server/prisma/schema.prisma#L160-L175) 仅支持单个 `docId` 外链，无法将父目录及其下级章节整体发布为可导航站点。
  - **改动要求**：在 `docs/02` 冻结契约后，为分享模型增加目录发布范围标记（如 `includeChildren`）；新增基于合法 `ShareAccessToken` 的受控子树与子文档只读拉取接口，严格过滤 `isRestricted` 与 `isDeleted` 节点，严禁泄漏无权兄弟或祖先节点（遵循 `BR-02`）。

- [ ] **S-KB-2 `[功能]` 全文检索多维过滤与跨空间检索**
  - **问题定位**：[`MeiliSearchService`](../apps/server/src/modules/search/meilisearch.service.ts#L52-L60) 仅配置 `workspaceId`、`isDeleted`、`isRestricted`、`allowedUserIds` 为可过滤字段，[`SearchQueryRequestDto`](../apps/server/src/modules/search/dto/search-query.dto.ts#L5-L13) 仅接收 `q` 与 `limit`。
  - **改动要求**：索引文档同步写入 `tagIds`、`isLocked`、`createdBy`、`updatedAt` 并更新 `filterableAttributes`；[`SearchController`](../apps/server/src/modules/search/search.controller.ts#L14-L21) 支持按标签、定稿状态、作者与更新时间筛选，并按需提供跨已授权工作空间检索接口（同步更新 `@syncnote/shared`）。

- [ ] **S-KB-3 `[功能]` 空间共享文件资料库 & 空间模板存储支撑**
  - **问题定位**：[`Attachment`](../apps/server/prisma/schema.prisma#L200-L222) `docId` 虽可为空，但缺乏面向团队资料共享的场景筛选与独立资料上传流程；空间自定义模板尚无服务端持久化能力。
  - **改动要求**：完善空间级共享文件查询（支持未挂靠文档的直接上传、类型与上传人筛选，保持 `BR-07` 硬配额与 SHA-256 去重校验）；若纳入自定义模板，新增空间模板存储表或模板标记接口（衔接 [`CreateDocumentRequestDto`](../apps/server/src/modules/document/dto/create-document.dto.ts#L22-L24)）。

- [ ] **S-KB-4 `[功能]` `[安全]` 轻量知识治理扩展（有效期复审 / 阅读统计 / 动态水印）**
  - **改动要求**（按第 0 节选型按需启用）：`Document` 扩展 `reviewAt`（复审过期提醒时间）与 `viewCount`（轻量防刷浏览计数）；`Workspace` / `DocumentShare` 增加动态水印配置开关，变更同步写入 `docs/01`、`docs/02` 与 Prisma 迁移。

---

## 2. Web 客户端、外链页面与交互体验

> 范围：`apps/web/`、`scripts/e2e-browser-walkthrough.mjs`。

### P1 · 核心业务闭环、多端响应式与异常处理

- [x] **W-P1-1 `[完整性]` `[多端]` 打通 `VIEWER`、定稿锁定态及外链 `COMMENT` 评论全链路**
  - **问题定位**：
    1. [`CollabEditor.tsx`](../apps/web/src/components/Editor/CollabEditor.tsx#L1495) 向检查器传入 `canEdit={!isEditorReadOnly}`，[`DocumentOutline.tsx`](../apps/web/src/components/Outline/DocumentOutline.tsx#L1015) 用 `{canEdit && ...}` 隐藏评论输入框；[`CollabEditor.tsx`](../apps/web/src/components/Editor/CollabEditor.tsx#L1602) 也将 `isEditorReadOnly` 传给 `InlineCommentThreadCard`，导致 `VIEWER` 和锁定态文档无法评论/回复/解决。
    2. [`PublicSharePage.tsx`](../apps/web/src/components/PublicSharePage.tsx#L207-L287) 与 [`publicShare.ts`](../apps/web/src/services/publicShare.ts#L17-L28) 仅支持发顶层评论，不支持 `COMMENT` 访客回复与解决/重开。
  - **改动要求**：将正文编辑权限（`canEdit`）与评论权限（`canComment`）解耦；在 `PublicSharePage` 补齐 `COMMENT` 访客回复、解决/重开评论交互与服务方法；修复 `DocumentOutline` 全局评论区回复列表与回复输入。

- [x] **W-P1-2 `[完整性]` `[多端]` 修复外链页面嵌套图片未刷新访问地址**
  - **问题定位**：[`PublicSharePage.tsx`](../apps/web/src/components/PublicSharePage.tsx#L36) 仅判断顶层 `contentAst.content` 是否包含 `type === 'image'`，位于表格、引用或 Callout 内的图片不会刷新代理地址。
  - **改动要求**：递归检查 `contentAst` 内所有嵌套子节点的 `image` 节点后再触发 `refreshShareImages`。

- [x] **W-P1-3 `[多端]` 修复移动端/窄屏侧边栏布局挤压与响应式适配**
  - **问题定位**：[`LeftSidebar.tsx`](../apps/web/src/components/Sidebar/LeftSidebar.tsx#L140-L160) 在 `max-width: 767px` 渲染了全屏 `fixed` 遮罩 `.sn-sidebar-backdrop`（[`index.css`](../apps/web/src/index.css#L1034-L1043)），但 `<aside>` 仍处于 [`App.tsx`](../apps/web/src/App.tsx#L523) 的弹性流内（`relative shrink-0`），小屏展开侧栏会严重挤压 `<main>` 画布。
  - **改动要求**：在 `< 768px` 断点下将侧边栏切换为 `fixed` 抽屉浮层；巡检窄屏下顶栏操作栏、右检查器、全屏弹窗及多维表格（[`index.css`](../apps/web/src/index.css#L1049-L1070)）的横向滚动与触控交互。

- [ ] **W-P1-4 `[多端]` `[封装]` 补齐断网/离线状态提示、消除批注静默吞错与收敛 HTTP 封装**
  - **问题定位**：
    1. [`CollabEditor.tsx`](../apps/web/src/components/Editor/CollabEditor.tsx#L532-L540) WS 断连后仅在内部置 `isConnected = false`，未在正文区显示明确断网/离线横幅，也未监听浏览器 `online`/`offline` 事件。
    2. [`CollabEditor.tsx`](../apps/web/src/components/Editor/CollabEditor.tsx#L1138-L1205) 多处批注操作 `catch {}` 静默吞错，且 `handleAddInlineReply` 在请求失败后仍写入假 ID `'reply-${Date.now()}'`。
    3. [`apiClient.ts`](../apps/web/src/services/apiClient.ts) 与 [`publicShare.ts`](../apps/web/src/services/publicShare.ts) 各自维护一套 `fetch`、响应解包与错误映射；[`attachmentUrlCache.ts`](../apps/web/src/services/attachmentUrlCache.ts#L12-L24) 需与 `@syncnote/shared` 统一实现。
  - **改动要求**：增加离线只读/重连提示横幅；失败时回滚乐观 UI 并展示 `toast` 错误提示；抽取共享 `httpTransport` 供登录端与外链端复用；待 `@syncnote/shared`（`S-P1-1`）导出就绪后替换 `isExpiringAttachmentUrl` 与无冒号 LexoRank 生成器（清除离线种子中的冒号格式）。

### P1+ · 知识库形态显性化重构（第一阶段 · 纯客户端落地）

- [x] **W-KB-1 `[功能]` `[多端]` 启用门户首页默认落地并升级团队知识库概览**
  - **问题定位**：[`App.tsx`](../apps/web/src/App.tsx#L183-L188) 默认选中第一篇文档（`list[0]?.id`）直接进入编辑器画布，绕过 [`WorkspaceDashboard.tsx`](../apps/web/src/components/Dashboard/WorkspaceDashboard.tsx)；首页定位偏向个人“静谧文稿”，缺少团队知识分类、权威定稿专区、模板入口与共享存储直达。
  - **改动要求**：无 `docId` 路由参数时默认呈现 [`WorkspaceDashboard.tsx`](../apps/web/src/components/Dashboard/WorkspaceDashboard.tsx)；首页新增**已定稿权威知识专区**（聚合 `isLocked` 文档与定稿状态）、**根目录章节卡片**（展示直接子页面预览与文档数）、**标签专题聚合入口**、**模板快速新建栏**以及**文件存储/外链共享直达入口**；将 Hero 文案与按钮从“新建文稿/手稿”调整为团队知识库语义。

- [x] **W-KB-2 `[功能]` `[多端]` 文档页升级为“知识库章节阅读优先”体验**
  - **问题定位**：
    1. 已实现的 [`SubpageGallery.tsx`](../apps/web/src/components/Editor/SubpageGallery.tsx) 未接入 [`CollabEditor.tsx`](../apps/web/src/components/Editor/CollabEditor.tsx)，父级章节页看不到下级页面卡片。
    2. [`CollabEditor.tsx`](../apps/web/src/components/Editor/CollabEditor.tsx#L333-L338) 对 `EDITOR+` 在未锁定时默认直接可编辑，缺少防误触“阅读态 / 编辑态”切换；右侧检查器默认折叠（`isOutlineOpen = false`，[第 193 行](../apps/web/src/components/Editor/CollabEditor.tsx#L193)）；底部缺少“上一篇 / 下一篇”导航；[`DocumentMetaBar.tsx`](../apps/web/src/components/Editor/DocumentMetaBar.tsx#L185-L189) 仍展示 `§ FOLIO · 协同手稿`。
  - **改动要求**：
    1. 在 [`CollabEditor.tsx`](../apps/web/src/components/Editor/CollabEditor.tsx) 正文下方挂载 `SubpageGallery`，并在页面底部补齐按目录树顺序的**上一篇 / 下一篇**连续翻页栏；
    2. 为具备写权限的内部成员增加显式的**“阅读模式 / 编辑模式”切换**（降低查阅误触），大屏优化右侧大纲显性引导；
    3. 将 `§ FOLIO · 协同手稿`、侧栏 [`LeftSidebar.tsx`](../apps/web/src/components/Sidebar/LeftSidebar.tsx#L279-L284) 的“新建空白文稿”等文案统一升级为知识库页面/章节语义，并将文档附件、定稿锁状态与修改记录从折叠菜单适度前移。

- [x] **W-KB-3 `[功能]` 团队预置模板中心与结构化建页入口**
  - **问题定位**：后端 [`CreateDocumentRequestDto`](../apps/server/src/modules/document/dto/create-document.dto.ts#L22-L24) 已接收 `initialAst`，但前端新建入口只能生成空白页（承接 `W-P2-4` 模板要求）。
  - **改动要求**：提供内置模板选择入口（空白页、团队规范/SOP、技术方案设计、需求规格 PRD、事故复盘、会议纪要），选中后生成结构化 `initialAst` 创建文档（配合 `S-P0-4` 保障搜索与导出不丢正文），保留一键空白创建快捷路径。

- [x] **W-KB-4 `[功能]` 全局检索面板路径语境与筛选增强**
  - **问题定位**：[`SearchModal.tsx`](../apps/web/src/components/Modals/SearchModal.tsx#L48-L136) 仅展示标题与片段，未呈现所属目录路径、定稿状态徽章及过滤栏。
  - **改动要求**：搜索结果卡片显示祖先面包屑路径、定稿锁定徽章与标签；弹窗增加“仅看已定稿”、“按标签筛选”快速筛选条（一期基于已加载树完成前端过滤，二期无缝对接 `S-KB-2` 服务端多维筛选）。

### P2 · 功能细项补齐、知识库二期联调、前端解耦（`ADR-06`）与跨平台 E2E

- [ ] **W-P2-1 `[功能]` 空间设置标签管理 & 角色可见性裁剪（FR-02 / FR-12 / FR-14）**
  - [`SettingsModal.tsx`](../apps/web/src/components/Settings/SettingsModal.tsx#L149-L165) 补充“标签管理”页签（接入 `PATCH/DELETE /tags/:tagId`），并按角色隐藏无权页签。
  - [`TrashModal.tsx`](../apps/web/src/components/Modals/TrashModal.tsx#L116-L180) 按角色隐藏“清空回收站 / 永久删除”（仅 `ADMIN`+）与“恢复”（`EDITOR`+）。

- [ ] **W-P2-2 `[功能]` 个人收藏拖拽排序（FR-12）**
  - 在 [`LeftSidebar.tsx`](../apps/web/src/components/Sidebar/LeftSidebar.tsx#L340-L372) 为星标文稿接入拖拽排序并持久化 LexoRank 顺序。

- [ ] **W-P2-3 `[功能]` 版本任意对比与全局审计时间筛选（FR-08 / FR-09）**
  - [`VersionDrawer.tsx`](../apps/web/src/components/Modals/VersionDrawer.tsx#L115) 支持任选两版或历史版对比当前 working 正文做 Diff。
  - [`AuditLogConsole.tsx`](../apps/web/src/components/Settings/tabs/AuditLogConsole.tsx#L184-L229) 接入时间范围筛选交互（对接 `S-P1-3` 的 `startAt` / `endAt` 查询参数）。

- [ ] **W-P2-4 `[功能]` 编辑器与创建/打印细节（FR-03 / FR-04 / FR-15）**
  - [`FormattingToolbar.tsx`](../apps/web/src/components/Editor/FormattingToolbar.tsx#L1-L20) 与浮动气泡栏补充下划线按钮。
  - 新建文档模板入口见 `W-KB-3`。
  - 补齐锁定备注/原因输入 UI、锁定态下禁用 `ShareModal`/`VersionDrawer` 写操作按钮并支持管理员 `forceUnlock`。
  - 在 [`index.css`](../apps/web/src/index.css) 补充 `@media print` 浏览器打印排版样式（配合第 0 节导出口径结论）。

- [ ] **W-P2-5 `[封装]` 收敛右抽屉单一状态机与拆分巨型前端模块（`ADR-06`）**
  - 将 [`RightDrawerHost.tsx`](../apps/web/src/components/Drawers/RightDrawerHost.tsx#L32-L67) 的 `drawerStore` 与 [`CollabEditor.tsx`](../apps/web/src/components/Editor/CollabEditor.tsx) 本地的 `isOutlineOpen` / `inspectorTab` 合并为单一互斥抽屉状态机。
  - 逐步将 [`knowledgeBaseStore.ts`](../apps/web/src/services/knowledgeBaseStore.ts)（1619 行）拆分为 `authStore` / `workspaceStore` / `treeStore` / `documentStore`，并将 `CollabEditor.tsx`（1647 行）与 `DocumentOutline.tsx` 中的协同连接、评论业务、检查器子视图拆成独立模块并补充核心组件单测。

- [ ] **W-KB-5 `[功能]` `[多端]` 团队知识库二期联调（依第 0 节选型与 `S-KB-1` ~ `S-KB-4` 契约冻结后实施）**
  - **目录级外链阅读站点**：[`ShareModal.tsx`](../apps/web/src/components/Modals/ShareModal.tsx) 支持勾选“发布含子页面的目录树”，[`PublicSharePage.tsx`](../apps/web/src/components/PublicSharePage.tsx) 渲染左侧章节树与上/下篇切换。
  - **空间共享文件资料库视图**：新增空间级共享文件中心入口（复用并扩展 [`StorageQuotaView.tsx`](../apps/web/src/components/Settings/tabs/StorageQuotaView.tsx)），支持按文件类型过滤、直接上传、预览与外链拷贝。
  - **治理状态与防泄密展示**：按 `S-KB-4` 结论接入页面动态水印层、复审到期状态标识及阅读热度展示，并补充跨空间检索筛选联调（对接 `S-KB-2`）。

- [ ] **W-P2-6 `[交付]` `[多端]` 改造跨平台 E2E 回归脚本**
  - 改造 [`scripts/e2e-browser-walkthrough.mjs`](../scripts/e2e-browser-walkthrough.mjs#L189-L290)：去掉 `d:\draft\se` 与本机 Chrome 硬编码路径，替换失效的 `.sn-auth-demo` / `aside.sn-sidebar` 等旧选择器，覆盖桌面端与移动端窄屏真实交互断言（非注入 mock DOM）。

---

## 3. 联合验收与仓库清理

- [ ] **M-1 `[交付]` 统一文档口径**
  - 对齐 [02_系统设计与重构规范.md](./02_系统设计与重构规范.md#L136-L176) 中 `/health` 根路径（非 `/api/v1/health`）、`channel:doc:reset` 频道名、导出格式与空间更新权限，以及 [README.md](../README.md) 的包清单（补充 `packages/mcp-server` 并修复代码块格式）；若启用第二阶段知识库扩展（`S-KB-*` / `W-KB-5`），同步更新 [01_需求规格说明书.md](./01_需求规格说明书.md) 与 [02_系统设计与重构规范.md](./02_系统设计与重构规范.md)。
- [ ] **M-2 `[交付]` 清理根目录临时文件**
  - 清理或归档仓库根目录未提交临时产物：`.audit/poc-i3.spec.ts`、`.playwright-cli/`、`c1.png`–`c12.png`、`crop_*.png`、`tmp.md`（若保留 `.playwright-cli/` 类本地缓存需补充进 [`.gitignore`](../.gitignore)）。
- [ ] **M-3 `[交付]` 全量门禁验收**
  - 最终运行并核验：`pnpm preflight`、`pnpm typecheck`、`pnpm test`、`pnpm build`、`pnpm test:smoke`、跨平台 E2E 回归。
