# 全栈验收记录（2026-12-03）

> 状态：**代码门禁与真实基础设施 smoke 已通过**。局域网、反向代理与弱网场景尚未验证。
> 环境：Windows + Git Bash，Node v24.19.0，pnpm 9.0.0。
> 代码：工作区快照（包含本轮未提交改动），基线提交 `338a135`。

## 1. 已执行

| 命令 | 结果 |
| --- | --- |
| `pnpm preflight` | 通过（开发模式） |
| `pnpm --filter @syncnote/shared build` | 通过 |
| `pnpm typecheck` | 5 个包全部通过 |
| `pnpm test` | server 27 suites/355；web 26 files/166；collab 10/49；shared 2/14；mcp-server 2/28，合计 612 全绿 |
| `pnpm build` | 通过 |
| `pnpm --filter @syncnote/server db:generate` | 通过 |
| `node --check scripts/functional-smoke.mjs` | 通过 |
| `node --check scripts/e2e-browser-walkthrough.mjs` | 通过 |
| `git -c core.whitespace=cr-at-eol diff --check` | 通过 |
| `docker compose up -d` | PostgreSQL、Redis、MinIO、Meilisearch 全部 healthy |
| `pnpm --filter @syncnote/server db:deploy` | 应用 4 条待执行迁移，`migrate status` 显示 up to date |
| `curl http://localhost:3000/health` | 200，database=ok，redis=ok |
| `pnpm --filter @syncnote/server start:prod` | 编译产物启动成功，仍能读取根 `.env`，`/health` 返回 200 |
| `pnpm test:smoke` | **25/25 passed**（含双客户端协同、锁、版本、分享、附件、搜索、审计、20 客户端收敛） |
| 局域网附件上传（Docker 容器模拟第二主机） | 通过：经 `http://10.150.87.185:4173` 注册、建空间/文档、presign、容器 PUT 200、confirm、下载 200 且 SHA-256 一致、`Range: bytes=0-15` 返回 206 |
| 生产构建 demo 门禁 | `pnpm --filter @syncnote/web build` 后 dist 中未出现“离线体验/体验空间”入口字符串 |
| 生产 preflight 负例 | 用临时 `NODE_ENV=production` 配置运行，正确拒绝默认 JWT 密钥和空 `CORS_ORIGINS` |

## 2. 未执行 / 阻塞

| 项目 | 原因 | 下一步 |
| --- | --- | --- |
| 局域网双机 / Nginx WSS 反代 | 已用 Docker 容器模拟第二主机验证附件代理上传/下载，尚未用真实第二台机器和域名/证书验证反代 | 见 `docs/03_部署与运维手册.md` 第 5 节 |
| 弱网重连 | 需要网络损伤工具 | Chrome DevTools 或 `tc netem` |
| GitHub Actions | 本地无 GitHub Actions 运行器 | 推送后观察 `.github/workflows/ci.yml` 首次运行 |

## 3. 复现步骤

```bash
pnpm install --frozen-lockfile
cp .env.example .env
pnpm preflight
pnpm --filter @syncnote/shared build
pnpm --filter @syncnote/server db:generate
docker compose up -d
pnpm --filter @syncnote/server db:deploy
pnpm typecheck
pnpm test
pnpm build

# 另开两个终端
pnpm --filter @syncnote/server dev
pnpm --filter @syncnote/collab dev

pnpm test:smoke
```

## 4. 本轮重点回归

- 受限子树移出：未授权 403；授权移出后保持 `isRestricted=true` 并继承边界白名单；嵌套受限边界保留自己更窄的 ACL。
- 定稿锁：`updateTitle`、`updateMeta`、`tag attach/detach`、`setAcls` 在锁定态被拒绝。
- 分享：锁定态 `createShare` 被拒绝；分享 `allowExport=false` 时非图片附件下载 403，图片预览仍可用。
- 审计：空间解散、成员增删改有记录；删除空间后审计日志不被级联清空；文档粉碎保留标题快照。
- 限流：登录用户按 userId 分桶，匿名按 IP；`JwtAuthGuard` 先于 `RateLimitGuard`。
- 配置：根 `.env` 单源；生产 CORS 必须显式白名单。
- 附件代理通道：上传失败会销毁请求/管道流；票据 5 分钟且读流前复核成员/ACL/分享；分享撤销、成员移除后旧票据失效；单段 `Range` 返回 206，越界返回 416；`allowExport=false` 仅放行安全栅格图片预览。

## 5. 结论

当前可以判定“代码级门禁 + 本机真实基础设施 smoke + 容器模拟局域网附件上传通过”。仍不能判定“生产就绪”：真实局域网双机、反向代理 WSS、弱网重连和 CI 首次运行尚未验证。
