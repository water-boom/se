# Noter —— 企业级高并发实时协同知识库系统

[![TypeScript](https://img.shields.io/badge/TypeScript-5.4-blue.svg)](https://www.typescriptlang.org/)
[![Node](https://img.shields.io/badge/Node.js-%3E%3D20.0-green.svg)](https://nodejs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-10.x-red.svg)](https://nestjs.com/)
[![React](https://img.shields.io/badge/React-18.x-61dafb.svg)](https://react.dev/)
[![Yjs](https://img.shields.io/badge/CRDT-Yjs-orange.svg)](https://yjs.dev/)

Noter 是面向团队的协同知识库，支持多级目录、Yjs 实时协同、文档定稿锁、版本差异与恢复、受控外链分享及文档导出。

现行验收依据见 [v2.0 需求规格](docs/01_需求规格说明书.md) 和 [系统设计与重构规范](docs/02_系统设计与重构规范.md)；部署、反代与备份见 [部署与运维手册](docs/03_部署与运维手册.md)。交互原型与早期报告见 [历史验收归档](docs/archive/acceptance/README.md)。

---

## 🌟 核心特性与亮点

### 1. 无限层级目录树与拓扑防环 (LexoRank Engine)
- **Base-36 任意插入单调排序**：基于 LexoRank 算法，在任意两个相邻文档之间仅需一次 O(1) 数据库更新即可实现稳定排序，杜绝全表重排锁表风险。
- **物化路径与拓扑防环**：通过 `treePath` 物化路径机制实现严格环路拦截，杜绝父节点被拖入自身后代节点产生孤岛。
- **回收站孤儿自愈 (Orphan Self-Healing)**：级联软删除；当从回收站恢复孤儿子节点时，若原父节点已不存在，自动提升至空间根目录。

### 2. Yjs CRDT 毫秒级多端协同与 Awareness
- **二进制增量差量传输**：基于 Hocuspocus WebSocket 协议与 Yjs 二进制 StateVector 差量编解码，单次击键网络开销低至几十字节。
- **实时光标与选区广播**：毫秒级多协作者光标与彩色位置同步指示。
- **防抖落盘与双向持久化**：内存态 CRDT 与数据库 Markdown/ProseMirror AST 双向映射。

### 3. 文档定稿锁

- 文档平时允许有编辑权限的成员同时编辑。定稿锁开启后，所有成员（含加锁人）只能阅读正文。
- 定稿状态持久化到数据库，在线协作者会收到状态通知。加锁人、空间所有者或管理员可以解除定稿锁。

### 4. Myers Diff 版本控制与前向单调追加 (V_{n+1})
- **版本快照与差异高亮**：精准记录每次里程碑修改的添加/删除行。
- **前向追加回滚**：回滚不擦除历史，而是以 V_{n+1} 前向追加生成新快照，保障数据历史不可篡改。

### 5. 受控分享与文档导出

- 分享链接支持只读或可评、密码、有效期及导出许可。
- 当前服务端支持 Markdown、HTML、PDF 和 Word 导出。v2.0 需求的验收范围及 PDF 形式见 [FR-15](docs/01_需求规格说明书.md#fr-15-文档导出)。

---

## 🏗️ Monorepo 项目结构

```text
├── apps/
│   ├── server/           # NestJS 核心后端服务 (RESTful API, Prisma, Redis, Meilisearch, MinIO)
│   ├── collab/           # Hocuspocus CRDT 实时协同服务 (WebSocket, Yjs StateVector)
│   └── web/              # React 18 + Vite + TailwindCSS + Tiptap 前端客户端
├── packages/
│   ├── shared/           # 跨端前后端统一共享契约库 (DTO, Enums, Types, Tree 算法)
│   └── mcp-server/       # 外部 Agent 只读检索与锁定状态
├── docs/                 # 系统架构设计、需求规格与数据字典文档
├── docker-compose.yml    # PostgreSQL, Redis, MinIO, Meilisearch 容器化依赖
└── pnpm-workspace.yaml   # Monorepo 工作空间依赖配置
```

---

## 🚀 快速启动指南

### 环境准备

安装 Node.js 20.6 或更高版本（Prisma 脚本使用 `node --env-file`）、pnpm 9 和 Docker Desktop。启动 Docker Desktop 并确认 Docker 引擎已运行。

### 首次初始化

在项目根目录执行：

```bash
# 仅在文件不存在时创建配置，避免覆盖已有配置
# macOS / Linux / Git Bash:
[ -f .env ] || cp .env.example .env
# Windows PowerShell:
# if (!(Test-Path .env)) { Copy-Item .env.example .env }

# 先安装依赖，再执行环境自检与数据库初始化
pnpm install
pnpm preflight

# 启动数据库及其他依赖
docker compose up -d

# 生成 Prisma 客户端并应用已有数据库迁移
pnpm --filter @syncnote/server db:generate
pnpm --filter @syncnote/server db:deploy
# server 与 collab 都优先读取仓库根目录 .env；不要在子包再复制一份配置

# 构建工作区共享包及应用
pnpm build
```

确认根目录 `.env` 中的数据库、Redis 和 JWT 配置与容器一致；server 与 collab 都优先读取它。配置文件包含敏感信息，请勿提交到版本库。升级已有环境时，先执行 `db:generate` 再执行 `db:deploy`；本次新增迁移会补齐 `attachment.status`，并把 `audit_log` 的 `workspace_id` / `doc_id` 外键改为 `SET NULL`，避免空间解散或文档粉碎时清空审计。生产部署必须显式设置 `CORS_ORIGINS`、`TRUST_PROXY` 与高强度 `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`，不要沿用开发默认值。

### 启动应用

```bash
pnpm run dev
```

打开 [http://localhost:5173](http://localhost:5173)，使用自己的账号登录或注册。后端 API 位于 `http://localhost:3000/api/v1`，协同服务位于 `ws://localhost:1234`。

**文档分享与空间邀请**。分享页可直接登录或注册。有内部访问权限的成员可以打开当前章节，具备编辑权限且文档未定稿时可直接进入编辑。可评论的外链支持实名或匿名评论。文档外链不授予空间成员身份。

空间所有者或管理员可在「分享 → 团队权限」或「设置 → 成员与权限」生成只读或编辑邀请，手动发送给受邀人。链接 7 天内一次有效，登录或注册并确认后加入整个空间。链接可以撤销，请勿公开转发。受限页面仍需单独授权。

### 首次使用示例知识库

新账号注册后，可在左上角空间菜单切换 **Noter 使用手册**（8 篇）、**Noter 练习场**（9 篇）和 **技术复习资料**（13 篇，含计算机网络与软件工程）。每个账号拥有独立副本，可直接编辑练习页。定稿页需要先解锁。版本备注里的核验结论仅供教学。

请先确保数据库迁移完成且 MinIO 存储桶已就绪。已有账号或初始化失败时，在仓库根目录运行以下命令，把邮箱换成已注册账号的邮箱。

```bash
pnpm --filter @syncnote/server db:starter user@example.org
```

若该账号已拥有任一同名空间或已导入的示例空间，命令会整组跳过。登录和重启不会重建已删除的内容。在根目录 `.env` 中设置 `SEED_STARTER_WORKSPACES=false` 并重启服务，可关闭新账号自动导入。

### 上传与下载文档附件

在可编辑文档正文输入 `/` 并选择“上传图片 / 附件”，也可以在正文粘贴或拖入文件。图片以内嵌方式显示。PDF、ZIP 等普通文件上传后可从“文档附件”抽屉下载。

### 输入数学公式

在文档编辑器中输入 `$E=mc^2$` 创建行内公式，输入 `$$\frac{a}{b}$$` 创建独立公式；也可以输入 `/`，从菜单选择公式示例。光标移出公式后显示渲染结果，点击结果可再次编辑源码。独立公式请在同一段落中输入。分享页面和版本预览也会显示公式，Markdown 导出保留 LaTeX 源码。

按 `Ctrl+C` 停止应用服务。如需停止依赖容器，运行 `docker compose stop`；数据卷会保留。

### 验证

```bash
pnpm preflight
pnpm typecheck
pnpm test
```

部分测试需要允许本地端口监听；受限环境可能无法运行 WebSocket 或 HTTP 集成测试。现有的部分全链路测试使用模拟数据库和 Redis，不能替代真实基础设施上的端到端测试。

应用启动后运行 `pnpm test:smoke` 可使用真实基础设施回归。脚本默认只允许 localhost/127.0.0.1，避免误打公网；在隔离的局域网测试环境可显式设置 `SMOKE_ALLOW_REMOTE=1` 并配合 `SMOKE_API_URL` / `SMOKE_WS_URL`。脚本会创建独立测试账号和工作空间，覆盖 20 客户端协同、定稿锁在断开连接后保持、授权解锁及附件直传下载。测试数据保留用于复查。

在可信的隔离局域网启动测试数据库和后端后，使用未指定公网地址的前端构建，运行 `pnpm --filter @syncnote/web preview --host 0.0.0.0` 提供同源入口，再执行 `pnpm test:e2e` 走查浏览器登录、模板创建、分享、外链评论与移动布局。默认使用本机 Chrome 或 Chromium。可通过 `CHROME_PATH` 指定浏览器路径，并通过 `E2E_REPORT` 保存走查结果。

早期测试记录见 [功能测试与修复报告](docs/archive/功能测试与修复报告.md)。部署服务端 PDF 导出时需保留 `apps/server/assets/fonts/` 字体和许可文件。

---

## 📄 开源许可证

本项目基于 [MIT License](./LICENSE) 协议开源。
