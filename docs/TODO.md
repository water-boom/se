# Noter 项目待办事项清单（TODO）

> 唯一需求与设计真源：[01_需求规格说明书.md](./01_需求规格说明书.md)、[02_系统设计与重构规范.md](./02_系统设计与重构规范.md)、[AGENTS.md](../AGENTS.md)。  
> 维度标签：`[安全]` 权限与密钥边界 · `[完整性]` 数据一致性与核心闭环 · `[多端]` 跨端/响应式/多环境兼容 · `[封装]` 共享抽象与模块边界 · `[功能]` 需求细项补齐 · `[交付]` 测试/CI/部署/清理。

---

## 0. 产品决策与接口约定

### 产品与权限口径

1. **文档导出**：保留服务端 Markdown、HTML、PDF、Word 四种下载格式，并提供浏览器打印视图；普通附件下载遵守外链导出权限。[需求规格](./01_需求规格说明书.md#fr-15-文档导出) · [系统设计](./02_系统设计与重构规范.md#4-标准化-restful-api-与-websocket-契约)
2. **空间信息修改**：保持既有 `OWNER` 权限，设计文档已同步。[系统设计](./02_系统设计与重构规范.md#4-标准化-restful-api-与-websocket-契约)
3. **团队知识库增量范围裁定**：
   - **第一阶段（仅客户端交互重构，已完成）**：启用门户首页默认落地、挂载 `SubpageGallery`、阅读/编辑态切换、上下篇导航、去“手稿”文案、显性化附件/锁/版本入口、预置模板创建与本地二次检索筛选。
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

- [x] **S-P0-1 `[完整性]` `[多端]` 修复定稿锁竞态导致协同编辑静默丢失（`I3`）**
  - 协同房间保留已通过写权限校验的状态，持久化时仍按协同修订号隔离。停机前关闭写入并刷新活跃房间，刷写失败会通知在线客户端。
  - 本机双客户端实测确认，定稿锁置位时数据库仍未保存最后一笔已接收编辑。实际发送 `SIGTERM` 后，该编辑落盘且定稿锁仍有效。

- [x] **S-P0-2 `[安全]` `[多端]` 修复 `apps/collab` 未读取 `JWT_SHARE_SECRET`**
  - **问题定位**：[`resolveJwtSecret`](../apps/collab/src/auth.ts#L39-L48) 与 [`verifyJwtToken`](../apps/collab/src/auth.ts#L127-L143) 仅读取 `JWT_ACCESS_SECRET`，忽略 `JWT_SHARE_SECRET`。生产环境配置独立外链密钥时，外链 WebSocket 握手会失败。
  - **改动要求**：按 token 类型或密钥校验逻辑支持 `JWT_SHARE_SECRET`（未单独配置时回落 `JWT_ACCESS_SECRET`），并在 `NODE_ENV=production` 时执行强密钥校验。
  - **验收**：`apps/collab/test/auth.spec.ts` 新增独立 `JWT_SHARE_SECRET` 验签通过与错误密钥拒绝用例。

- [x] **S-P0-3 `[安全]` 修正 `apps/collab` 鉴权顺序与无 `control` 分支的锁检查**
  - **问题定位**：
    1. [`onAuthenticate`](../apps/collab/src/index.ts#L308-L331) 在 `checkDocAccess` 之前比对 `collabRevision` 并抛出 `4409 DOCUMENT_RESTORED`，会向无权访客泄漏文档存在性与重置状态（违背 `BR-02` 防探测）。
    2. [`beforeHandleMessage`](../apps/collab/src/index.ts#L359-L377) 在 `control` 未初始化时的兜底分支仅校验会话与外链，未校验 `isLocked`。
  - **改动要求**：将 `checkDocAccess` 提前至 `collabRevision` 比对之前；确保 `beforeHandleMessage` 在任何分支均校验 `isLocked` 与只读态。
  - **验收**：无权用户携带任意 `revision` 连接均返回 `4403`（不触发 `4409`）；无 `control` 模式下锁定文档的写入帧被拦截。

- [x] **S-P0-4 `[完整性]` `[封装]` 修复 `DocumentService.create` 带 `initialAst` 时 `contentMd` 恒为空**
  - **问题定位**：[`DocumentService.create`](../apps/server/src/modules/document/document.service.ts#L57-L58) 生成了 `contentAst` 但硬编码 `const contentMd = ''`，导致新文档首版快照、Meilisearch 全文索引与导出在协同落盘前缺少内容。
  - **改动要求**：使用统一的 AST → Markdown 提取纯函数填充初始 `contentMd`。
  - **验收**：带 `initialAst` 创建文档后，数据库 `document.contentMd`、`documentVersion` v1 及导出结果均包含对应正文。

- [x] **S-P0-5 `[安全]` 附件直传票据权限降级拦截 & 生产预检补齐 `JWT_SHARE_SECRET`**
  - **问题定位**：
    1. [`uploadContentByTicket`](../apps/server/src/modules/attachment/attachment.service.ts#L496-L502) 仅判断 `permission === DocPermission.NONE`，已降级为 `READ` / `VIEWER` 的用户仍可凭未过期票据上传。
    2. [`scripts/preflight.mjs`](../scripts/preflight.mjs#L88-L96) 在 `NODE_ENV=production` 下未校验 `JWT_SHARE_SECRET`。
  - **改动要求**：`uploadContentByTicket` 须校验文档写权限（非 `NONE` 且非 `READ`）与空间可写权限（非 `VIEWER`）；`preflight.mjs` 在生产模式下校验 `JWT_SHARE_SECRET` 非默认值且长度 `>= 32`。

### P1 · 跨端共享封装与后端缺陷收敛

- [x] **S-P1-1 `[封装]` `[多端]` 将跨端纯函数收敛到 `packages/shared`**
  - **问题定位**：[`packages/shared/src/index.ts`](../packages/shared/src/index.ts#L1-L2) 当前仅导出 `types` 与 `policy`。Web 端 [`attachmentUrlCache.ts`](../apps/web/src/services/attachmentUrlCache.ts#L12-L24) 已支持识别 `ticket=` 与 `/attachments/:id/content`，但协同端 [`serializer.ts`](../apps/collab/src/serializer.ts#L3-L25) 的 `isExpiringPresignedUrl` 未同步更新；此外 AST ↔ Markdown 与无冒号 Base-36 LexoRank 校验/生成也分散在多端。
  - **改动要求**：
    1. 抽取统一的 `isExpiringAttachmentUrl`（覆盖 `ticket=`、`/attachments/:id/content`、`attachment://` 与 S3 签名参数）到 `packages/shared`，并在 `apps/collab` 完成替换。
    2. 抽取 AST → Markdown 纯函数与无冒号 Base-36 LexoRank 校验/生成 helper 到 `packages/shared`，供 `DocumentService`、`ExportService`、`Collab` 及客户端共用。
  - **验收**：`pnpm --filter @syncnote/shared build && pnpm --filter @syncnote/shared test` 通过。

- [x] **S-P1-2 `[完整性]` 修正空间容量统计口径 & 删空间 Redis 键前缀**
  - **问题定位**：
    1. [`getWorkspaceStorageStats`](../apps/server/src/modules/attachment/attachment.service.ts#L739-L747) 先按读取权限过滤附件再统计 `totalBytes`，导致非 `OWNER` 的 `ADMIN` 看到的已用容量低于真实硬配额。
    2. [`WorkspaceService.remove`](../apps/server/src/modules/workspace/workspace.service.ts#L240) 清理的 Redis 键为 `collab:saved:${id}`，而 Collab 实际键前缀为 `collab:saved_state:`。
  - **改动要求**：容量统计对管理员按空间真实有效附件全量统计（明细列表保持安全边界）；Redis 键前缀统一修正为 `collab:saved_state:`。

- [x] **S-P1-3 `[封装]` `[功能]` 后端服务边界收敛、审计时间筛选与 MCP 清理**
  - **改动要求**：
    1. `AttachmentService` 审计写入统一改走 `AuditService.recordLog`（确保留存 `details.documentTitle`）。
    2. 收敛 `DocumentPermissionGuard`、`ShareService`、`JwtStrategy` 重复的受限祖先查询为单一公共 helper。
    3. `WorkspaceController.create` 显式拦截外链访客 token，不再依赖数据库外键报错兜底。
    4. `AuditController`（及 `AuditService`）补齐全局审计日志的时间范围查询参数（`startAt` / `endAt`，ISO-8601），支持 `FR-09`。
    5. [`packages/mcp-server/src/types.ts`](../packages/mcp-server/src/types.ts#L5) 移除已下线的 `LockDocumentResponse` 导出。
    6. 按第 0 节拍板结果统一 [`WorkspaceService.update`](../apps/server/src/modules/workspace/workspace.service.ts#L147) 权限（`ADMIN+` 或 `OWNER`）。

### P2 · 容器联调与 CI 门禁

- [x] **S-P2-1 `[交付]` 锁定镜像版本 & 跑通真实基础设施 `test:smoke`**
  - [`docker-compose.yml`](../docker-compose.yml#L36) 中 `minio` 与 `minio-init` 已锁定同一 `pgsty/silo` 多架构镜像摘要。
  - 启动 Docker 服务，执行 `pnpm --filter @syncnote/server db:deploy` 与 `pnpm test:smoke`，验证 20 客户端协同、定稿锁持久化、代理直传/Range 下载、引用计数 GC 与权限隔离。

- [ ] **S-P2-2 `[交付]` 补全 CI 容器集成测试与生产预检**
  - 已新增 [CI 工作流](../.github/workflows/ci.yml)，覆盖生产预检和真实基础设施 smoke。待 GitHub Actions 首次实际运行。

### P2 · 团队知识库增量扩展（按第 0 节裁定后实施，契约先行）

- [x] **S-KB-1 `[功能]` `[安全]` 目录级外链发布支持（帮助中心模式）**
  - **已落地**：`docs/01`（`FR-10`）、`docs/02`（`§3.1`、`§4.1`、`§5.5`）与 `@syncnote/shared` 契约已冻结；`DocumentShare` 已增加 `includeChildren`，`ShareService` / `ShareController` 已实现基于合法 `ShareAccessToken` 的 `GET /shares/:token/tree` 与跨章文档访问鉴权，严格剪除 `isRestricted` 与 `isDeleted` 后代。

- [x] **S-KB-2 `[功能]` 全文检索多维过滤与跨空间检索**
  - **已落地**：`MeiliSearchService` 索引与 `filterableAttributes` 已同步写入 `tagIds`、`isLocked`、`createdBy`、`updatedAt`；`SearchController` 已支持标签、定稿状态、作者与时间范围筛选及 `GET /search` 跨已授权工作空间检索（含 PostgreSQL 降级兜底）。

- [x] **S-KB-3 `[功能]` 空间共享文件资料库 & 空间模板存储支撑**
  - **已落地**：已完善空间共享文件查询与无挂靠文档直接上传（支持分类、归属范围与上传人筛选，保持 `BR-07` 硬配额与 SHA-256 去重）；新增 `WorkspaceTemplate` 数据模型与 `/workspaces/:wsId/templates` CRUD 接口支撑空间模板沉淀。

- [x] **S-KB-4 `[功能]` `[安全]` 轻量知识治理扩展（`reviewAt` 复审治理定型版）**
  - **已落地（按选型裁剪）**：`Document` 已扩展 `reviewAt`（复审到期提醒时间），支持未锁定时通过元数据接口修改及加锁时一并设定，门户与文档元信息栏对包含已定稿在内的到期文档触发复审提醒；`viewCount` 阅读统计与动态水印层按本轮范围裁定暂缓推迟。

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

- [x] **W-P1-4 `[多端]` `[封装]` 补齐断网/离线状态提示、消除批注静默吞错与收敛 HTTP 封装**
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

- [x] **W-P2-1 `[功能]` 空间设置标签管理 & 角色可见性裁剪（FR-02 / FR-12 / FR-14）**
  - [`SettingsModal.tsx`](../apps/web/src/components/Settings/SettingsModal.tsx#L149-L165) 补充“标签管理”页签（接入 `PATCH/DELETE /tags/:tagId`），并按角色隐藏无权页签。
  - [`TrashModal.tsx`](../apps/web/src/components/Modals/TrashModal.tsx#L116-L180) 按角色隐藏“清空回收站 / 永久删除”（仅 `ADMIN`+）与“恢复”（`EDITOR`+）。

- [x] **W-P2-2 `[功能]` 个人收藏拖拽排序（FR-12）**
  - 在 [`LeftSidebar.tsx`](../apps/web/src/components/Sidebar/LeftSidebar.tsx#L397-L435) 为星标文稿接入拖拽排序并持久化 LexoRank 顺序。

- [x] **W-P2-3 `[功能]` 版本任意对比与全局审计时间筛选（FR-08 / FR-09）**
  - [`VersionDrawer.tsx`](../apps/web/src/components/Modals/VersionDrawer.tsx#L115) 支持任选两版或历史版对比当前 working 正文做 Diff。
  - [`AuditLogConsole.tsx`](../apps/web/src/components/Settings/tabs/AuditLogConsole.tsx#L184-L229) 接入时间范围筛选交互（对接 `S-P1-3` 的 `startAt` / `endAt` 查询参数）。

- [x] **W-P2-4 `[功能]` 编辑器与创建/打印细节（FR-03 / FR-04 / FR-15）**
  - [`FormattingToolbar.tsx`](../apps/web/src/components/Editor/FormattingToolbar.tsx#L1-L20) 与浮动气泡栏补充下划线按钮。
  - 新建文档模板入口见 `W-KB-3`。
  - 补齐锁定备注/原因输入 UI、锁定态下禁用 `ShareModal`/`VersionDrawer` 写操作按钮并支持管理员 `forceUnlock`。
  - 在 [`index.css`](../apps/web/src/index.css) 补充 `@media print` 浏览器打印排版样式（配合第 0 节导出口径结论）。

- [ ] **W-P2-5 `[封装]` 收敛右抽屉单一状态机与拆分巨型前端模块（`ADR-06`）**
  - 工作台的检查器、版本、审计与附件已共用 [drawerStore](../apps/web/src/stores/drawerStore.ts)；已提取 [协同连接与保存状态](../apps/web/src/components/Editor/useCollaborationState.ts) 和 [数据模型](../apps/web/src/services/store/models.ts)。
  - 逐步将 [`knowledgeBaseStore.ts`](../apps/web/src/services/knowledgeBaseStore.ts) 拆分为 `authStore` / `workspaceStore` / `treeStore` / `documentStore`，并将 `CollabEditor.tsx` 与 `DocumentOutline.tsx` 中的协同连接、评论业务、检查器子视图拆成独立模块并补充核心组件单测。

- [x] **W-KB-5 `[功能]` `[多端]` 团队知识库二期联调（已按 `S-KB-1` ~ `S-KB-4` 定型版闭环）**
  - **目录级外链阅读站点**：[`ShareModal.tsx`](../apps/web/src/components/Modals/ShareModal.tsx) 已补齐目录发布开关，[`PublicSharePage.tsx`](../apps/web/src/components/PublicSharePage.tsx) 与 [`publicShare.ts`](../apps/web/src/services/publicShare.ts) 已支持左侧章节目录树、`?doc=` 章节切换、上/下一章翻页及阅读大纲。
  - **空间共享文件资料库与自定义模板**：[`StorageQuotaView.tsx`](../apps/web/src/components/Settings/tabs/StorageQuotaView.tsx) 已支持空间级无挂靠上传、分类/归属/上传人筛选；[`TemplatePickerModal.tsx`](../apps/web/src/components/Modals/TemplatePickerModal.tsx)、[`WorkspaceDashboard.tsx`](../apps/web/src/components/Dashboard/WorkspaceDashboard.tsx) 与 [`CollabEditor.tsx`](../apps/web/src/components/Editor/CollabEditor.tsx) 已打通「存为空间模板」与自定义模板快速建页。
  - **多维/跨空间检索、`reviewAt` 复审治理与防误触阅读优先**：[`SearchModal.tsx`](../apps/web/src/components/Modals/SearchModal.tsx) 已接入当前/全部空间切换、时间预设、标签与定稿状态多维筛选及跨空间跳转；[`WorkspaceDashboard.tsx`](../apps/web/src/components/Dashboard/WorkspaceDashboard.tsx)、[`DocumentMetaBar.tsx`](../apps/web/src/components/Editor/DocumentMetaBar.tsx) 与 [`EditorHeader.tsx`](../apps/web/src/components/Editor/EditorHeader.tsx) 已实现 `reviewAt` 到期待复审提醒（含已定稿）与编辑/加锁设定；[`CollabEditor.tsx`](../apps/web/src/components/Editor/CollabEditor.tsx) 已默认启用已有文档防误触阅读优先偏好（`noter_read_first_mode`，动态水印与阅读统计暂缓）。

- [x] **W-P2-6 `[交付]` `[多端]` 改造跨平台 E2E 回归脚本**
  - 改造 [`scripts/e2e-browser-walkthrough.mjs`](../scripts/e2e-browser-walkthrough.mjs#L189-L290)：去掉 `d:\draft\se` 与本机 Chrome 硬编码路径，替换失效的 `.sn-auth-demo` / `aside.sn-sidebar` 等旧选择器，覆盖桌面端与移动端窄屏真实交互断言（非注入 mock DOM）。

---

## 3. 联合验收与仓库清理

- [x] **M-1 `[交付]` 统一文档口径**
  - 对齐 [02_系统设计与重构规范.md](./02_系统设计与重构规范.md#L136-L176) 中 `/health` 根路径（非 `/api/v1/health`）、`channel:doc:reset` 频道名、导出格式与空间更新权限，以及 [README.md](../README.md) 的包清单（补充 `packages/mcp-server` 并修复代码块格式）；若启用第二阶段知识库扩展（`S-KB-*` / `W-KB-5`），同步更新 [01_需求规格说明书.md](./01_需求规格说明书.md) 与 [02_系统设计与重构规范.md](./02_系统设计与重构规范.md)。
- [x] **M-2 `[交付]` 清理根目录临时文件**
  - 已由远端清理或纳入临时忽略口径；本地残留未追踪文件保留待联合收口时核验。
- [ ] **M-3 `[交付]` 全量门禁验收**
  - macOS 本地已通过 `pnpm preflight`、`pnpm typecheck`、`pnpm test`（615 项）、`pnpm build`、真实服务 smoke（26 项）及 Chrome 桌面与窄屏 E2E（4 项）。待 Windows 和 Linux 浏览器实机及 GitHub Actions 首跑。
