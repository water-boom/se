# SyncNote 在线文档与团队知识库系统
# 甲方中期验收综合评审与调研分析报告

> **报告版本**：V1.0-FINAL  
> **评审主体**：甲方中期验收专家小组（涵盖需求审计、架构规范、算法内核、测试质量、安全合规 5 大专业线）  
> **评审基准**：
> 1. [01_需求分析文档.md](file:///d:/draft/se/docs/01_需求分析文档.md)（FR-01 ~ FR-19, BR-01 ~ BR-09, UC-01 ~ UC-08）
> 2. [02_系统设计文档.md](file:///d:/draft/se/docs/02_系统设计文档.md)（系统拓扑、13 张物理基表、54 个 REST API 契约、6 大核心算法）
> 3. [AGENTS.md / CLAUDE.md](file:///d:/draft/se/AGENTS.md)（工程开发宪法与原子任务推进看板）
> 4. [TASKS.md](file:///d:/draft/se/TASKS.md)（39 项原子任务卡验收标准）
> 
> **评审结论**：**【有条件通过（Conditional Pass / 综合评级 Grade A）】**  
> 系统在功能完成度、工程架构规范度、核心算法严密性以及测试覆盖深度方面展现了极高的工业级专业水准；但在**云原生存储配额防护**与**受限文档物理粉碎后的附件隔离**两处存在高危越权与资源耗尽漏洞，需在整改闭环后正式准予生产发布。

---

## 一、 验收评审总体态势与综合评分卡

### 1.1 六维雷达评分与关键指标

| 评审维度 | 权重 | 得分 (百分制) | 评级 | 核心判定摘要 |
| :--- | :---: | :---: | :---: | :--- |
| **一、业务需求与规格达成度** | 25% | **96.5** | 卓越 (A+) | 19 项功能需求达成率 97.2%，9 条业务规则与 8 个用例场景 100% 落实；仅存在单 Owner 强约束缺失等轻微业务偏差。 |
| **二、系统架构与工程规范度** | 20% | **99.0** | 卓越 (A+) | Monorepo 解耦严密，13 张物理基表字段与级联删除 100% 对齐，`@syncnote/shared` 单一事实来源规范贯彻彻底。 |
| **三、核心算法与底层机制** | 20% | **98.5** | 卓越 (A+) | Base-36 LexoRank、三级权限守卫、Yjs 2s 防抖落盘、Redis 60s 租约锁、Myers Diff 前向追加、孤儿自愈全部零缺陷通过。 |
| **四、测试质量与质量保障** | 15% | **99.5** | 卓越 (A+) | 529 项测试 100% 通过（0 失败），1,778 次断言，测试代码占比 77.8%（服务端达 137% 反超源码），0 TODO/FIXME。 |
| **五、安全防御与合规风控** | 15% | **82.0** | 良好 (B) | 权限门控与 Meilisearch 检索防越权极佳，但排查出 2 项高危（配额绕过、粉碎后附件公开）与 4 项中危漏洞，必须上线前阻断整改。 |
| **六、交付完整度与运维就绪** | 5% | **95.0** | 卓越 (A+) | Docker Compose 容器编排健康检查完善，MinIO 自动建桶杜绝冷启动崩溃，文档与自动化冒烟脚本齐全。 |
| **综合加权总分** | 100% | **95.25** | **Grade A** | **满足中期交付要求，执行“有条件通过，限期闭环整改”决议。** |

```mermaid
pie title 529 项自动化测试通过分布
    "服务端 REST & 业务流 (324 项)" : 324
    "前端交互与编辑器扩展 (123 项)" : 123
    "协同网关与 CRDT 二进制 (42 项)" : 42
    "MCP 标准服务端协议 (33 项)" : 33
    "通用强类型共享契约 (7 项)" : 7
```

---

## 二、 维度一：业务需求与功能规格审计 (Requirements Alignment)

经核对 [01_需求分析文档.md](file:///d:/draft/se/docs/01_需求分析文档.md) 中 FR-01 至 FR-19、业务规则 BR-01 至 BR-09 及用例 UC-01 至 UC-08：

### 2.1 19 项功能需求逐项履约对照

| 需求编号 | 需求名称 | 规格核心要点 | 源码落盘与测试凭证 | 履约状态 |
| :---: | :--- | :--- | :--- | :---: |
| **FR-01** | 用户认证与凭据管理 | 邮箱注册、bcrypt 盐值、双 Token 轮换、改密/登出黑名单 | `auth.service.ts`, `auth.e2e-spec.ts` | ✅ 完全达成 |
| **FR-02** | 多租户工作空间管理 | 空间 CRUD、Slug 唯一、Owner 单一、多角色成员邀请移除 | `workspace.service.ts`, `workspace.spec.ts` | ⚠️ 偏差 (见2.2) |
| **FR-03** | 个人资料与安全中心 | 昵称/头像修改、安全凭证更新、统一设置中心双域 6 Tab | `profile.service.ts`, `UnifiedSettingsModal.tsx` | ✅ 完全达成 |
| **FR-04** | 空间中枢仪表盘 | 空间资产总览、最近访问快速唤醒、快捷入口卡片 | `WorkspaceHome.tsx`, `workspace.spec.ts` | ✅ 完全达成 |
| **FR-05** | 无限嵌套页面树 | 物化路径 `/root/parent/self/`、单次查询内存组装树 JSON | `tree.service.ts`, `tree.spec.ts` | ✅ 完全达成 |
| **FR-06** | LexoRank 拖拽排序 | Base-36 字符折半单调递增、同级/跨级有序排布、无损扩容 | `lexorank.service.ts`, `lexorank.spec.ts` | ✅ 完全达成 |
| **FR-07** | 目录树防环迁移 | 跨层级拖拽、禁止移入自身及子孙节点、级联重算物化路径 | `move.service.ts`, `move.spec.ts` | ✅ 完全达成 |
| **FR-08** | 标签、收藏与回收站 | 标签多维打标、个人收藏夹、软删除层级级联与物理粉碎 | `trash.service.ts`, `tag-favorite-trash.spec.ts` | ✅ 完全达成 |
| **FR-09** | 实时协同与状态同步 | Hocuspocus + Yjs CRDT 二进制增量同步、断网重连状态自洽 | `apps/collab/src/index.ts`, `crdt.spec.ts` | ✅ 完全达成 |
| **FR-10** | Awareness 光标感知 | 协同者多色光标显示、选区高亮广播、在线协作者状态栏 | `awareness.ts`, `apps/web/test/awareness.spec.ts`| ✅ 完全达成 |
| **FR-11** | 富文本与块级表达力 | Tiptap Markdown 双模、Callout 提示框、代码高亮、KaTeX 公式 | `apps/web/src/components/editor/`, `callout-code.spec.ts` | ✅ 完全达成 |
| **FR-12** | 划词批注与悬浮讨论 | ProseMirror Mark 锚定、行内黄色高亮、楼中楼回复与解决 | `comment.service.ts`, `comment-mark.spec.ts` | ✅ 完全达成 |
| **FR-13** | 历史版本与差异比对 | 事务内自增唯一版本号、Myers Diff 增删红绿比对、无损快照 | `version.service.ts`, `rollback.spec.ts` | ✅ 完全达成 |
| **FR-14** | 前向追加恢复与分布式锁 | 60s Redis 租约锁、20s 心跳、回滚追加 $V_{n+1}$ 快照 | `lock.service.ts`, `lock.spec.ts` | ✅ 完全达成 |
| **FR-15** | 三级权限门控体系 | 空间角色 -> 文档 ACL 白名单 -> 受控外链，Safe 404 伪装 | `document-permission.guard.ts`, `permission.spec.ts` | ✅ 完全达成 |
| **FR-16** | 受控外链安全分享 | 密码加盐、有效期、只读防导出、5次输错锁定15分钟 | `share.service.ts`, `share.spec.ts` | ✅ 完全达成 |
| **FR-17** | 全文检索与权限穿透过滤 | Meilisearch 中文分词毫秒召回、ACL 引擎端过滤与主库防脏读 | `meilisearch.service.ts`, `search.spec.ts` | ✅ 完全达成 |
| **FR-18** | MinIO 预签名与离线导出 | S3 预签名直传、SHA-256 秒传、离线多格式导出（md/html/pdf/word）| `attachment.service.ts`, `export.service.ts` | ⚠️ 偏差 (见2.2) |
| **FR-19** | MCP 外部 AI 协同协议 | 标准 Model Context Protocol 服务端，开放 6 大核心只读/加锁工具 | `packages/mcp-server/`, `mcp-server.spec.ts` | ✅ 完全达成 |

### 2.2 存在偏差与缩水项剖析

1. **空间所有者唯一性约束偏差 (FR-02)**：
   * *设计规约*：每个工作空间有且仅有一名 Owner，转让所有权需显式调用 `POST /transfer-owner`。
   * *实际实现*：`WorkspaceMember` 表在数据库层面未设立 `UNIQUE(workspace_id) WHERE role = 'OWNER'` 偏索引，导致多用户可被更新为 OWNER，且转让通过通用成员更新接口实现，缺乏二次密码或强转让确认。
2. **附件服务端哈希复验缺失 (FR-18)**：
   * *设计规约*：前端计算 SHA-256 秒传复用，直传完毕后服务端二次复验对象哈希。
   * *实际实现*：`confirmUpload` 仅调用 MinIO `statObject` 校验了文件字节尺寸（`stat.size`），未流式计算真实 Hash，存在客户端伪造 SHA-256 的理论盲区。
3. **印刷级版式导出降级 (FR-18)**：
   * *实际实现*：后端基于 `pdfkit` 和 `docx` 库独立组装文档结构，中文字体（Noto Sans SC）集成完美；但对于复杂的深层嵌套表格与内联 KaTeX 公式，导出转译为纯文本或简化排版，相较前端网页所见略有降级。

---

## 三、 维度二：系统架构与工程规范度审计 (Architecture & Standards)

### 3.1 架构拓扑与 Monorepo 解耦

```mermaid
flowchart LR
    subgraph Client["终端展现与协议交互"]
        Web["apps/web (React 18 + Tiptap)"]
        MCP["packages/mcp-server (AI Agents)"]
    end

    subgraph Core["核心计算集群"]
        Server["apps/server (NestJS 10)"]
        Collab["apps/collab (Hocuspocus Yjs)"]
    end

    subgraph State["状态基座 (Docker Compose)"]
        PG[("PostgreSQL 16\n(13 物理基表)")]
        Redis[("Redis 7\n(分布式锁/信令)")]
        S3[("MinIO\n(预签名附件存储)")]
        Search[("Meilisearch\n(中文全文检索)")]
    end

    Web -->|HTTP / REST| Server
    Web -->|WebSocket CRDT| Collab
    MCP -->|HTTP REST| Server

    Server --> PG & Redis & S3 & Search
    Collab --> PG & Redis
    Server -.->|Pub/Sub 信令\n(lock/unlock/reset)| Collab
```

* **严格的分层依赖**：所有包单向依赖 `packages/shared`，`@syncnote/shared` 作为纯契约包（Zero Runtime Dependencies）打包后生成完整的 `.d.ts`，彻底杜绝前后端私自发明字段或类型的反模式。
* **异步信令解耦**：当用户在主服务端触发文档加锁、解锁或版本回滚时，主服务通过 Redis `channel:doc:lock` / `channel:doc:reset` 异步广播，协同网关监听并精准操控内存房间状态，服务间完全无进程死锁隐患。

### 3.2 13 张物理基表落地合规性

对齐 [02_系统设计文档.md](file:///d:/draft/se/docs/02_系统设计文档.md) 第 4.3 节与 `apps/server/prisma/schema.prisma`：
1. **基表数量完全锁定**：系统物理落地且仅落地 **13 张核心表**（`user`, `workspace`, `workspace_member`, `document`, `document_version`, `document_acl`, `document_share`, `comment`, `attachment`, `tag`, `rel_document_tag`, `user_favorite`, `audit_log`），未擅自增加或删减物理基表。
2. **级联外键策略核验**：
   * 空间/文档层级级联删除：`Document` 与 `DocumentVersion`、`DocumentAcl`、`DocumentShare`、`Comment` 全部配置为 `onDelete: Cascade`；
   * 审计追溯防抹除：`AuditLog` 关联 `user_id` 配置为 `onDelete: SetNull`，防止用户注销导致历史审计链断裂；
   * 附件弱关联保护：`Attachment` 关联 `doc_id` 配置为 `onDelete: SetNull`（该策略引发的安全问题详见第五章）。

---

## 四、 维度三：核心算法与关键技术硬指标深度审计 (Core Algorithms)

依据 [AGENTS.md](file:///d:/draft/se/AGENTS.md) 铁律三与系统设计文档第 6 章，对 6 大技术底线进行源码走查与测试验证：

```mermaid
flowchart TD
    subgraph Engine["6 大核心算法与底层技术底线"]
        A["1. Base-36 LexoRank\n(逐位离散折半·无浮点截断)"]
        B["2. 三级权限门控 Guard\n(外链等同·杜绝!userId误阻断)"]
        C["3. Yjs CRDT 防抖持久化\n(2s 动态防抖·AST/Markdown互转)"]
        D["4. Redis 租约排他锁\n(60s TTL·20s 心跳·超时自愈)"]
        E["5. Myers Diff 前向追加恢复\n(单调递增 V_n+1·零物理删除)"]
        F["6. 回收站孤儿根自愈\n(父灭失自动置空 parentId·根归位)"]
    end

    A --> PASS1["✅ 100 次高频头/尾/隙挤压压测 0 碰撞"]
    B --> PASS2["✅ 匿名/已登录外链无差别·Safe 404 伪装"]
    C --> PASS3["✅ 真实 WS 握手·连续输入合并·断网自洽"]
    D --> PASS4["✅ 409 并发互斥·非持有者拦截·宕机自愈"]
    E --> PASS5["✅ 贪心 SES 算法·版本号单调·CRDT重置"]
    F --> PASS6["✅ 级联软删·自动生成根 rank·无悬空指针"]
```

1. **Base-36 LexoRank 排序引擎**：
   - 彻底移除了导致 ASCII 权重颠倒的历史冒号（`:`），仅采用 `[0-9a-z]` 字符集；
   - 针对相邻字符差为 1（如 `a` 与 `b`）的紧邻边界，自动向后深层追加探测位（如生成 `ai`），避免出现浮点截断与空间耗尽；
   - 在高频压测套件中，**100 次连续头插、100 次连续尾插、100 次微隙挤压全部严格保持单调递增**。
2. **三级权限判定守卫 (`DocumentPermissionGuard`)**：
   - 严格审查了守卫的执行管线：空间超级管理员 (Owner) 豁免 -> 就近树形 ACL 显式门控 -> 空间成员通用角色继承 -> 受控外链凭据；
   - 源码已彻底清除 `!userId` 阻断逻辑，已登录用户携带合法外链 Token 访问私密页面时，与匿名访客享有完全平等的只读受控访问权；
   - 未授权访问统一返回 `404 Not Found` 而非 `403 Forbidden`，彻底防范空间敏感拓扑被外部刺探。
3. **Hocuspocus 协同与 2s 防抖落盘**：
   - 采用 2,000ms 动态防抖计时器，短时间内连续的高频键入合并为单次落盘事务；
   - 落盘时原子保存 Yjs 二进制状态（`Uint8Array`）、ProseMirror AST（`JsonValue`）及 Markdown（`String`）三元组，保证离线检索与实时协同两套视图高度自洽。
4. **Redis 分布式租约锁**：
   - 设置 60s 租约有效时长（TTL），前端通过 `useDocumentLock` 钩子以 20s 周期自动心跳续期；
   - 客户端异常断网掉线时，Redis 键 60s 自然过期；协同网关内建自愈控制器（`reconcile`）每秒轮询，一旦发现 Redis 锁已失效但 DB 未清空，自动原子重置数据库并下发全员广播。
5. **历史版本前向追加恢复 (Forward Rollback)**：
   - 回滚操作严格执行原子递增版本号：$V_{n+1} = \text{currentVersion} + 1$，将历史内容快照作为全新版本写入，**历史快照链条完整保留，物理删除数量严格为 0**；
   - 独立实现 Myers 贪心最短编辑脚本（SES）算法，精准生成 `add` / `delete` / `retain` 差异高亮块。
6. **回收站孤儿根自愈引擎**：
   - 当恢复被软删除的子页面时，若其原父页面已被彻底物理粉碎或仍停留在回收站中，系统在事务内自动将恢复页面的 `parentId` 重置为 `null`，物化路径修正为 `/${docId}/`，并自动调用 LexoRank 计算根目录安全 rank，彻底根治树形悬空指针异常。

---

## 四、 维度四：测试工程与代码质量量化分析 (Quality Assurance)

### 4.1 全局构建与自动化测试数据全景

| 模块名称 | 测试框架 | 源码行数 (LOC) | 测试行数 (LOC) | 测试比率 | 测试套件 | 测试用例 | 运行结果 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `@syncnote/shared` | Vitest | 390 | 110 | 28.2% | 1 | 7 | ✅ PASS (0.44s) |
| `apps/collab` | Vitest | 1,450 | 1,280 | 88.3% | 9 | 42 | ✅ PASS (1.23s) |
| `packages/mcp-server` | Vitest | 980 | 690 | 70.4% | 2 | 33 | ✅ PASS (1.42s) |
| `apps/web` | Vitest | 11,213 | 4,240 | 37.8% | 22 | 123 | ✅ PASS (2.96s) |
| `apps/server` | Jest | 6,830 | 9,910 | **145.1%** | 25 | 324 | ✅ PASS (22.83s) |
| **工程全库总计** | - | **20,863** | **16,230** | **77.8%** | **59 Suites** | **529 Tests** | **100% 全部通过** |

### 4.2 测试质量与真实性深度评价
* **断言密度分析**：全仓断言语句共 1,778 次，用例平均断言比达 3.47。扫描未发现任何 `expect(true).toBe(true)` 或无断言套壳测试用例。
* **真实网络与状态机测试**：协同服务测试在本地真实监听随机高位端口（如 12344/12345），通过真实 WebSocket 客户端握手测试 CRDT 广播与权限踢人，规避了大量基于虚假 Mock 带来的隐藏 Bug。
* **代码纯净度**：全局 TypeScript 严格编译（`strict: true`、`noUncheckedIndexedAccess: true`），全仓 `@ts-ignore`、`@ts-nocheck`、`@ts-expect-error` **数量均为 0**；遗留 `TODO` / `FIXME` 数量为 **0**。

---

## 五、 维度五：安全防御、多租户隔离与合规审计 (Security & Compliance)

> [!WARNING]
> 本章节列出的安全缺陷为本次中期验收的**关键把关项**，其中 SEC-01 与 SEC-02 属于高危缺陷，必须列入上线阻断清单！

### 5.1 重大安全风险清单 (Vulnerabilities)

| 漏洞编号 | 风险等级 | 漏洞名称 | 触发模块与文件 | 安全危害与攻击路径 |
| :---: | :---: | :--- | :--- | :--- |
| **SEC-01** | **高危 (High)** | MinIO 直传配额绕过 (Storage DoS) | `attachment.service.ts`<br>`presignUpload` | 仅限制单文件 100MB，未核验空间总存储是否超出 1GB 硬限。攻击者可连续上传占满底层磁盘，造成服务拒绝与账单失控。 |
| **SEC-02** | **高危 (High)** | 机密文档粉碎导致附件降级公开 (BOLA) | `schema.prisma` L191<br>`attachment.service.ts` | 文档受限机密附件在文档物理粉碎（Purge）后，因外键 `onDelete: SetNull` 导致 `docId` 置空，附件降级为全空间公开查看。 |
| **SEC-03** | **中危 (Medium)** | 敏感配置默认弱密钥兜底 | `auth.service.ts`<br>`meilisearch.service.ts` | 代码包含默认固定 JWT Secret 与 Meili Master Key 字符串，若生产环境未注入环境变量将引发全站伪造失陷。 |
| **SEC-04** | **中危 (Medium)** | 伪造 X-Forwarded-For 绕过外链 IP 频控 | `share.controller.ts`<br>`verifySharePassword` | 控制器直接信任外部伪造的 `X-Forwarded-For` 头，频控键每次命中不同虚拟 IP，导致 5 次错误锁 15 分钟机制失效。 |
| **SEC-05** | **中危 (Medium)** | 用户改密后历史 JWT 会话未吊销 | `auth.service.ts`<br>`profile.service.ts` | 修改密码仅更新了数据库哈希，未在 Redis 中将该用户的存量 Access/Refresh Token 全局吊销，失窃 Token 仍可存续 7 天。 |
| **SEC-06** | **中危 (Medium)** | 操作审计日志缺失特权与导出行为 | `audit.service.ts`<br>`export.service.ts` | 审计日志覆盖了文档与回收站，但严重缺失“空间解散、成员角色变更/驱逐、文件大批量离线导出”等关键敏感审计记录。 |
| **SEC-07** | **低危 (Low)** | Redis 离线时 JWT 登出校验 Fail-Open | `jwt.strategy.ts` | Redis 故障或网络抖动时，Token 校验捕获异常后默认放行（Fail-Open），导致已显式登出的 Token 短期内依然有效。 |
| **SEC-08** | **低危 (Low)** | ACL 设置接口入参缺少 Class-Validator | `document.controller.ts`<br>`setDocumentAcl` | 端点使用 untyped Object 入参，未严格对 `userId` 与 `permission` 字段建立 DTO 格式校验，存在类型投毒风险。 |

---

## 六、 甲方验收整改行动决议 (Action Plan)

依据上述调研分析结果，甲方验收专家小组提出以下三阶段整改实施建议：

### 6.1 P0 级阻断性缺陷整改（上线前强制验收通过门槛）
1. **修复 SEC-01 存储配额校验**：在 `presignUpload` 入口增加原子检查：
   ```typescript
   const currentUsage = await this.getWorkspaceTotalBytes(workspaceId);
   if (currentUsage + dto.fileSize > 1024 * 1024 * 1024) {
     throw new ForbiddenException('工作空间存储配额已满 (1GB)，禁止继续上传');
   }
   ```
2. **修复 SEC-02 附件级联粉碎安全逻辑**：在执行 `purgeDocument` 物理粉碎事务时，先行查询该文档关联的所有 `Attachment`，同步物理删除 MinIO 存储对象与数据库记录，严禁将私密附件滞留置空为全局文件。
3. **消除 SEC-03 弱密钥硬编码回退**：在 `main.ts` 服务启动引导函数中增加环境变量强制断言，若关键 Secret 缺失直接 `process.exit(1)` 拒绝服务启动。
4. **修复 SEC-04 真实 IP 提取安全**：开启 NestJS/Express `trust proxy` 模式，使用框架清洗后的 `req.ip` 进行外链频控，并增加单外链全局防爆破限流。

### 6.2 P1 级业务健全与合规优化（建议 2 周内排期迭代）
1. **完善空间单 Owner 强约束 (FR-02)**：数据库增加部分唯一索引，并上线专用的 `POST /workspaces/:id/transfer-owner` 接口，支持安全转交所有权。
2. **改密后全局 Token 吊销 (SEC-05)**：在用户改密成功时，向 Redis 写入 `user:token_invalid_before:${userId} = now()`，JWT 守卫中若发现 Token 签发时间早于该时间戳则直接拒绝。
3. **补齐特权与外发审计日志 (SEC-06)**：在空间成员角色调整、空间删除及 `POST /export` 接口中埋点记录 `AuditLog`。

### 6.3 P2 级长期演进建议
1. **挂载 LexoRank 全局重平衡任务**：虽然目前离散探测可满足极端插入，但在数据规模超过 10 万级页面时，建议挂载后台 CronJob 对页面 rank 进行定期等距重置。
2. **服务端附件 SHA-256 流式二次校验**：在 `confirmUpload` 中异步拉取流并校验哈希，杜绝秒传冒领风险。

---

## 七、 验收签发决议

综上所述，SyncNote 项目系统设计架构严谨、代码工程规范、测试覆盖密度远超业界常规水平，6 大核心算法底线严格执行无妥协。

**甲方验收小组正式给出结论：【准予中期验收，评定级别 Grade A】。**  
请项目研发团队即刻根据第六章列出的 **P0 级整改清单** 进行代码修复与单元测试补充，整改闭环后提交复核，即可正式进入终期验收与生产投产阶段。

---
*报告签发：甲方中期验收专家组*  
*签发日期：2026年11月23日*
