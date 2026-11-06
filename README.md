# SyncNote —— 企业级高并发实时协同知识库系统

[![TypeScript](https://img.shields.io/badge/TypeScript-5.4-blue.svg)](https://www.typescriptlang.org/)
[![Node](https://img.shields.io/badge/Node.js-%3E%3D20.0-green.svg)](https://nodejs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-10.x-red.svg)](https://nestjs.com/)
[![React](https://img.shields.io/badge/React-18.x-61dafb.svg)](https://react.dev/)
[![Yjs](https://img.shields.io/badge/CRDT-Yjs-orange.svg)](https://yjs.dev/)
[![Tests](https://img.shields.io/badge/Tests-296%20Passed-brightgreen.svg)]()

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

### 1. 环境准备
确保本机安装了以下环境：
- **Node.js**: >= 20.x
- **pnpm**: >= 9.x
- **Docker & Docker Compose**: 运行基础设施服务

### 2. 启动依赖容器集群
`ash
docker-compose up -d
`
启动的服务包括：
* **PostgreSQL**: localhost:5432 (数据库: syncnote_db)
* **Redis**: localhost:6379
* **MinIO**: localhost:9000 (控制台: 9001)
* **Meilisearch**: localhost:7700

### 3. 安装依赖与构建共享包
`ash
# 安装 monorepo 依赖
pnpm install

# 初始化环境变量
cp .env.example .env
cp .env.example apps/server/.env

# 执行 Prisma 数据库迁移与客户端生成
pnpm --filter @syncnote/server prisma:generate
pnpm --filter @syncnote/server prisma:migrate
`

### 4. 运行全套构建
`ash
pnpm -r run build
`

### 5. 启动开发服务
`ash
# 启动所有服务 (后端 API + 协同 WebSocket + Web 前端)
pnpm run dev
`
访问地址：
* **Web 前端客户端**：[http://localhost:5173](http://localhost:5173)
* **RESTful API 服务**：[http://localhost:3000/api/v1](http://localhost:3000/api/v1)
* **Hocuspocus 协同服务**：ws://localhost:1234

---

## 🧪 测试与质量保证

项目遵循高标准测试驱动与防御性编程规范，涵盖单元测试、集成测试与端到端链路测试：

`ash
# 运行全库测试套件
pnpm test
`

### 测试通过概览：
- **packages/shared**：6 项全部 PASS（类型契约、枚举与排序算法）
- **pps/collab**：14 项全部 PASS（WebSocket 鉴权握手、CRDT 增量编码、Awareness 广播）
- **pps/web**：4 项全部 PASS（前端组件结构、Yjs 二进制合并、排他锁交互）
- **pps/server**：18 个测试套件，**272 项测试全部 PASS**（涵盖鉴权、空间、成员 RBAC、移动防环、软删除自愈、排他锁心跳、Myers Diff、受控分享、预签名直传、全文检索等）
- **总计：296 / 296 PASS (100% 通过率)**

---

## 📄 开源许可证

本项目基于 [MIT License](./LICENSE) 协议开源。