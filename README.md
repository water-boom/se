# SyncNote —— 企业级高并发实时协同知识库系统

[![TypeScript](https://img.shields.io/badge/TypeScript-5.4-blue.svg)](https://www.typescriptlang.org/)
[![Node](https://img.shields.io/badge/Node.js-%3E%3D20.0-green.svg)](https://nodejs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-10.x-red.svg)](https://nestjs.com/)
[![React](https://img.shields.io/badge/React-18.x-61dafb.svg)](https://react.dev/)
[![Yjs](https://img.shields.io/badge/CRDT-Yjs-orange.svg)](https://yjs.dev/)

SyncNote 是一款面向研发团队与专业知识管理的高性能、高可靠协同知识库系统。系统深度整合现代前端技术栈与微服务架构，支持无限层级目录树、Yjs CRDT 实时毫秒级协同编辑、Redis 分布式租约排他锁、Myers Diff 差异比对与前向版本回滚、受控外链分享及多格式离线导出。

---

## 🌟 核心特性与亮点

### 1. 无限层级目录树与拓扑防环 (LexoRank Engine)
- **Base-36 任意插入单调排序**：基于 LexoRank 算法，在任意两个相邻文档之间仅需一次 O(1) 数据库更新即可实现稳定排序，杜绝全表重排锁表风险。
- **物化路径与拓扑防环**：通过 	reePath 物化路径机制实现严格环路拦截，杜绝父节点被拖入自身后代节点产生孤岛。
- **回收站孤儿自愈 (Orphan Self-Healing)**：级联软删除；当从回收站恢复孤儿子节点时，若原父节点已不存在，自动提升至空间根目录。

### 2. Yjs CRDT 毫秒级多端协同与 Awareness
- **二进制增量差量传输**：基于 Hocuspocus WebSocket 协议与 Yjs 二进制 StateVector 差量编解码，单次击键网络开销低至几十字节。
- **实时光标与选区广播**：毫秒级多协作者光标与彩色位置同步指示。
- **防抖落盘与双向持久化**：内存态 CRDT 与数据库 Markdown/ProseMirror AST 双向映射。

### 3. Redis 分布式排他租约锁
- **排他独占编辑态**：基于 Redis 原子指令实现 60s 租约排他锁，他人访问自动切换为只读保护模式，防御高并发覆写。
- **20s 心跳原子续期**：客户端后台静默续期与断网自动降级防死锁。

### 4. Myers Diff 版本控制与前向单调追加 (V_{n+1})
- **版本快照与差异高亮**：精准记录每次里程碑修改的添加/删除行。
- **前向追加回滚**：回滚不擦除历史，而是以 V_{n+1} 前向追加生成新快照，保障数据历史不可篡改。

### 5. 受控分享与纯离线多格式导出
- **受控加密外链**：支持加盐密码验证、自定义过期时效与防导出只读水印。
- **客户端纯离线导出**：不依赖服务器重型依赖，前端直接将富文本渲染并导出为 Markdown (.md)、网页 (.html)、PDF (.pdf) 与 Word (.docx)。

---

## 🏗️ Monorepo 项目结构

`	ext
├── apps/
│   ├── server/           # NestJS 核心后端服务 (RESTful API, Prisma, Redis, Meilisearch, MinIO)
│   ├── collab/           # Hocuspocus CRDT 实时协同服务 (WebSocket, Yjs StateVector)
│   └── web/              # React 18 + Vite + TailwindCSS + Tiptap 前端客户端
├── packages/
│   └── shared/           # 跨端前后端统一共享契约库 (DTO, Enums, Types, Tree 算法)
├── docs/                 # 系统架构设计、需求规格与数据字典文档
├── docker-compose.yml    # PostgreSQL, Redis, MinIO, Meilisearch 容器化依赖
└── pnpm-workspace.yaml   # Monorepo 工作空间依赖配置
`

---

## 🚀 快速启动指南

### 环境准备

安装 Node.js 20 或更高版本、pnpm 9 和 Docker Desktop。启动 Docker Desktop 并确认 Docker 引擎已运行。

### 首次初始化

在项目根目录执行：

```bash
# 仅在文件不存在时创建配置，避免覆盖已有配置
[ -f .env ] || cp .env.example .env
[ -f apps/server/.env ] || cp .env.example apps/server/.env

# 启动数据库及其他依赖
docker compose up -d

# 安装依赖、生成 Prisma 客户端并应用已有数据库迁移
pnpm install
pnpm --filter @syncnote/server exec prisma generate
pnpm --filter @syncnote/server exec prisma migrate deploy

# 构建工作区共享包及应用
pnpm build
```

确认两个环境文件中的数据库、Redis 和 JWT 配置与容器一致。配置文件包含敏感信息，请勿提交到版本库。

### 启动应用

```bash
pnpm run dev
```

打开 [http://localhost:5173](http://localhost:5173)，使用自己的账号登录或注册。后端 API 位于 `http://localhost:3000/api/v1`，协同服务位于 `ws://localhost:1234`。

### 输入数学公式

在文档编辑器中输入 `$E=mc^2$` 创建行内公式，输入 `$$\frac{a}{b}$$` 创建独立公式；也可以输入 `/`，从菜单选择公式示例。光标移出公式后显示渲染结果，点击结果可再次编辑源码。独立公式请在同一段落中输入。分享页面和版本预览也会显示公式，Markdown 导出保留 LaTeX 源码。

按 `Ctrl+C` 停止应用服务。如需停止依赖容器，运行 `docker compose stop`；数据卷会保留。

### 验证

```bash
pnpm typecheck
pnpm test
```

部分测试需要允许本地端口监听；受限环境可能无法运行 WebSocket 或 HTTP 集成测试。现有的部分全链路测试使用模拟数据库和 Redis，不能替代真实基础设施上的端到端测试。

真实基础设施回归可在应用启动后运行 `pnpm test:smoke`。脚本会创建独立测试账号和工作空间，包含 20 客户端协同与真实 60 秒租约到期检查。测试数据保留用于复查。

本轮回归与修复范围、尚未验收的需求和性能指标见 [功能测试与修复报告](docs/功能测试与修复报告.md)。PDF 已支持中文字体和多页文本；PDF/Word 的复杂图片、表格及公式版式仍需完善。部署服务端时需保留 `apps/server/assets/fonts/` 字体和许可文件。

---

## 📄 开源许可证

本项目基于 [MIT License](./LICENSE) 协议开源。
