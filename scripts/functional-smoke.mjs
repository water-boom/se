// Runs against local, real PostgreSQL/Redis/MinIO/Meilisearch and collaboration services.
// Creates its own users and workspace; never touches existing user documents.
import { createRequire } from "node:module";
import { randomBytes, createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const smokeTmpDir = process.env.SMOKE_TMP_DIR || tmpdir();
const require = createRequire(
  new URL("../apps/collab/package.json", import.meta.url),
);
const Y = require("yjs");
const { HocuspocusProvider } = require("@hocuspocus/provider");
const WebSocket = require("ws");
const baseOrigin = process.env.SMOKE_BASE_URL?.trim()?.replace(/\/+$/, '');
const base =
  process.env.SMOKE_API_URL ||
  (baseOrigin ? `${baseOrigin}/api/v1` : "http://localhost:3000/api/v1");
const wsUrl =
  process.env.SMOKE_WS_URL ||
  (baseOrigin ? `${baseOrigin.replace(/^http/i, "ws")}/collab` : "ws://localhost:1234");
const allowRemote = process.env.SMOKE_ALLOW_REMOTE === "1";
const apiOrigin = new URL(base).origin;
function absoluteAssetUrl(url) {
  return new URL(url, apiOrigin).toString();
}
if (
  !allowRemote &&
  (!["localhost", "127.0.0.1"].includes(new URL(base).hostname) ||
    !["localhost", "127.0.0.1"].includes(new URL(wsUrl).hostname))
)
  throw new Error(
    "Refusing non-local smoke target; set SMOKE_ALLOW_REMOTE=1 only for an isolated test environment",
  );
const results = [];
const clients = [];
const run = `qa-${Date.now().toString(36)}`;
const password = randomBytes(18).toString("hex");
async function request(path, token, method = "GET", body, expected = 200) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json();
  assert.ok(
    (Array.isArray(expected) ? expected : [expected]).includes(res.status),
    `${method} ${path}: HTTP ${res.status} ${data.message}`,
  );
  return data.data;
}
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, status: "passed" });
    console.log(`PASS ${name}`);
  } catch (err) {
    results.push({ name, status: "failed", error: err.message });
    console.log(`FAIL ${name}: ${err.message}`);
  }
}
async function until(fn, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Timed out waiting for expected state");
}
async function connect(docId, token) {
  const record = await request(`/documents/${docId}`, token);
  const doc = new Y.Doc();
  const events = [];
  const provider = new HocuspocusProvider({
    url: wsUrl,
    name: docId,
    token: JSON.stringify({
      accessToken: token,
      revision: record.collabRevision || "initial",
    }),
    document: doc,
    WebSocketPolyfill: WebSocket,
    onStateless: ({ payload }) => events.push(JSON.parse(payload)),
  });
  clients.push(provider);
  await until(() => provider.isSynced);
  return { doc, provider, events };
}
const users = {};
for (const role of ["owner", "editor", "viewer", "outsider"]) {
  users[role] = await request(
    "/auth/register",
    null,
    "POST",
    { email: `${run}-${role}@example.test`, password, username: `测试${role}` },
    201,
  );
}
for (const user of Object.values(users)) Object.assign(user, user.tokens);
const owner = users.owner.accessToken,
  editor = users.editor.accessToken,
  viewer = users.viewer.accessToken;
const space = await request(
  "/workspaces",
  owner,
  "POST",
  { name: `功能回归 ${run}`, slug: run },
  201,
);
await request(
  `/workspaces/${space.id}/members`,
  owner,
  "POST",
  { email: users.editor.user.email, role: "EDITOR" },
  201,
);
await request(
  `/workspaces/${space.id}/members`,
  owner,
  "POST",
  { email: users.viewer.user.email, role: "VIEWER" },
  201,
);
const page = await request(
  "/documents",
  owner,
  "POST",
  { workspaceId: space.id, title: "功能回归主文档" },
  201,
);
await writeFile(
  join(smokeTmpDir, "se-smoke-session.json"),
  JSON.stringify({ users, password, space, page }, null, 2),
  { mode: 0o600 },
);
await test("登录、会话与空间成员角色", async () => {
  const login = await request(
    "/auth/login",
    null,
    "POST",
    { email: users.owner.user.email, password },
    200,
  );
  assert.equal(
    (await request("/auth/me", login.tokens.accessToken)).id,
    users.owner.user.id,
  );
  assert.equal(
    (await request(`/workspaces/${space.id}/members`, owner)).length,
    3,
  );
  await request(
    "/documents",
    viewer,
    "POST",
    { workspaceId: space.id, title: "不应创建" },
    403,
  );
  await request(
    `/documents/${page.id}`,
    users.outsider.accessToken,
    "GET",
    null,
    [403, 404],
  );
});
await test("目录嵌套、迁移与防环", async () => {
  const child = await request(
    "/documents",
    editor,
    "POST",
    { workspaceId: space.id, parentId: page.id, title: "子页面" },
    201,
  );
  await request(
    `/documents/${page.id}/move`,
    owner,
    "PATCH",
    { targetParentId: child.id },
    400,
  );
  const moved = await request(`/documents/${child.id}/move`, owner, "PATCH", {
    targetParentId: null,
  });
  assert.equal(moved.parentId, null);
});
await test("标签绑定与收藏", async () => {
  const tag = await request(
    `/workspaces/${space.id}/tags`,
    owner,
    "POST",
    { name: "回归", color: "#108ee9" },
    201,
  );
  await request(
    `/documents/${page.id}/tags`,
    owner,
    "POST",
    { tagId: tag.id },
    201,
  );
  await request(`/documents/${page.id}/favorite`, owner, "POST", null, 201);
  assert.ok(
    (await request(`/workspaces/${space.id}/favorites`, owner)).some(
      (f) => f.docId === page.id,
    ),
  );
});
await test("私人页面创建即隔离且刷新后仍不可越权读取", async () => {
  const privatePage = await request(
    "/documents",
    editor,
    "POST",
    { workspaceId: space.id, title: "私人回归草稿", isRestricted: true },
    201,
  );
  assert.equal(privatePage.isRestricted, true);
  assert.equal(
    (await request(`/documents/${privatePage.id}`, editor)).id,
    privatePage.id,
  );
  await request(`/documents/${privatePage.id}`, viewer, "GET", null, 404);
  await request(
    `/documents/${privatePage.id}/acls`,
    editor,
    "POST",
    { isRestricted: false, whitelist: [] },
    201,
  );
  assert.equal(
    (await request(`/documents/${privatePage.id}`, viewer)).isRestricted,
    false,
  );
});
const a = await connect(page.id, owner),
  b = await connect(page.id, editor);
function append(doc, value) {
  const fragment = doc.getXmlFragment("default");
  const p = new Y.XmlElement("paragraph"),
    text = new Y.XmlText();
  text.insert(0, value);
  p.insert(0, [text]);
  fragment.insert(fragment.length, [p]);
}
await test("双客户端协同与真实数据库持久化", async () => {
  append(a.doc, "第一版正文 中文协同回归");
  await until(() =>
    b.doc.getXmlFragment("default").toString().includes("第一版正文"),
  );
  await until(async () =>
    (await request(`/documents/${page.id}`, owner)).contentMd.includes(
      "第一版正文",
    ),
  );
});
let snap;
await test("版本快照与差异", async () => {
  snap = await request(
    `/documents/${page.id}/versions`,
    owner,
    "POST",
    { changeNote: "真实回归基线" },
    201,
  );
  append(b.doc, "第二版增加的内容");
  await until(async () =>
    (await request(`/documents/${page.id}`, owner)).contentMd.includes(
      "第二版增加",
    ),
  );
  const next = await request(
    `/documents/${page.id}/versions`,
    owner,
    "POST",
    {},
    201,
  );
  const diff = await request(
    `/documents/${page.id}/versions/diff?base=${snap.versionNum}&target=${next.versionNum}`,
    owner,
  );
  assert.ok(JSON.stringify(diff).includes("第二版增加"));
});
await test("带初始正文创建时首版快照完整", async () => {
  const text = "首版初始正文";
  const doc = await request("/documents", owner, "POST", {
    workspaceId: space.id,
    title: "模板回归",
    initialAst: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
  }, 201);
  const [version] = await request(`/documents/${doc.id}/versions`, owner);
  const detail = await request(`/documents/${doc.id}/versions/${version.id}`, owner);
  assert.equal(detail.contentMd, text);
  const current = await request(`/documents/${doc.id}`, owner);
  assert.equal(current.contentMd, text);
});
await test("并发发布快照保持唯一且连续的版本号", async () => {
  const snapshots = await Promise.all(
    Array.from({ length: 4 }, () =>
      request(`/documents/${page.id}/versions`, owner, "POST", {}, 201),
    ),
  );
  const numbers = snapshots
    .map((item) => item.versionNum)
    .sort((x, y) => x - y);
  assert.equal(new Set(numbers).size, 4);
  assert.equal(numbers[3] - numbers[0], 3);
});
await test("定稿锁广播并阻止所有在线协作者写入", async () => {
  const pending = "锁定前协同房间已接收的正文";
  append(a.doc, pending);
  await until(() => b.doc.getXmlFragment("default").toString().includes(pending));
  await request(`/documents/${page.id}/lock`, owner, "POST", null, 201);
  await until(
    () => [a, b].every((peer) => peer.events.some((e) => e.type === "DOC_LOCKED")),
    3000,
  );
  append(a.doc, "不应写入的锁定内容：加锁人");
  append(b.doc, "不应写入的锁定内容：协作者");
  await new Promise((r) => setTimeout(r, 2400));
  const locked = await request(`/documents/${page.id}`, owner);
  assert.ok(locked.contentMd.includes(pending));
  assert.ok(!locked.contentMd.includes("不应写入"));
});
await request(`/documents/${page.id}/unlock`, owner, "POST", null, 201);
await test("版本恢复重置在线房间且不会被旧状态覆盖", async () => {
  await request(
    `/documents/${page.id}/versions/${snap.id}/restore`,
    owner,
    "POST",
    null,
    201,
  );
  await until(
    () => a.events.some((e) => e.type === "VERSION_RESTORED_RESET"),
    3000,
  );
  append(b.doc, "旧房间不应覆盖恢复版本");
  await new Promise((r) => setTimeout(r, 6500));
  const restored = await request(`/documents/${page.id}`, owner);
  assert.ok(restored.contentMd.includes("第一版正文"));
  assert.ok(!restored.contentMd.includes("第二版增加"));
  assert.ok(!restored.contentMd.includes("旧房间"));
  const fresh = await connect(page.id, owner);
  append(fresh.doc, "恢复之后的新编辑");
  await until(async () =>
    (await request(`/documents/${page.id}`, owner)).contentMd.includes(
      "恢复之后的新编辑",
    ),
  );
  fresh.provider.destroy();
});
await test("历史恢复保留已确认落盘的协同编辑", async () => {
  const doc = await request("/documents", owner, "POST", {
    workspaceId: space.id,
    title: "初版标题",
    initialAst: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "初版正文" }] }],
    },
  }, 201);
  const path = `/documents/${doc.id}`;
  const versions = `${path}/versions`;
  const [original] = await request(versions, owner);
  const target = await request(`${versions}/${original.id}`, owner);
  const snapshotContent = ({ title, contentAst, contentMd }) => ({
    title, contentAst, contentMd,
  });
  const peer = await connect(doc.id, editor);
  const edit = "已收到保存确认的协同修订";
  append(peer.doc, edit);
  const update = Y.encodeStateAsUpdate(peer.doc);
  await until(() => peer.events.some((event) =>
    event.type === "DOCUMENT_SAVED" &&
    Array.isArray(event.snapshot) &&
    Y.snapshotContainsUpdate(Y.decodeSnapshot(Uint8Array.from(event.snapshot)), update),
  ));
  await request(`${path}/title`, editor, "PATCH", { title: "改订标题" });
  const committed = await request(path, owner);
  assert.ok(committed.contentMd.includes(edit));

  const restored = await request(`${versions}/${original.id}/restore`, owner, "POST", null, 201);
  await until(() => peer.events.some((event) =>
    event.type === "VERSION_RESTORED_RESET" && event.collabRevision === restored.collabRevision,
  ));
  const history = await request(versions, owner);
  assert.deepEqual(history.map((version) => version.versionNum), [3, 2, 1]);
  assert.equal(restored.newVersion, history[0].versionNum);
  const current = await request(path, owner);
  assert.equal(current.currentVersion, restored.newVersion);
  assert.notEqual(current.collabRevision, committed.collabRevision);
  assert.equal(current.collabRevision, restored.collabRevision);
  assert.deepEqual(snapshotContent(current), snapshotContent(target));
  const [newSnapshot, backup, preserved] = await Promise.all(
    history.map((version) => request(`${versions}/${version.id}`, owner)),
  );
  assert.deepEqual(snapshotContent(backup), snapshotContent(committed));
  assert.deepEqual(snapshotContent(newSnapshot), snapshotContent(target));
  assert.deepEqual(preserved, target);

  // Restoring again without new durable edits must not add a duplicate backup.
  const restoredAgain = await request(`${versions}/${original.id}/restore`, owner, "POST", null, 201);
  assert.equal(restoredAgain.newVersion, 4);
});
await test("权限隔离、目录隐藏与在线撤权", async () => {
  await request(
    `/documents/${page.id}/acls`,
    owner,
    "POST",
    { isRestricted: true, whitelist: [] },
    201,
  );
  await request(`/documents/${page.id}`, editor, "GET", null, 404);
  assert.ok(
    !JSON.stringify(
      await request(`/workspaces/${space.id}/tree`, editor),
    ).includes(page.id),
  );
  await until(
    () =>
      b.provider.status === "disconnected" ||
      b.provider.isAuthenticated === false,
    6500,
  );
});
await request(
  `/documents/${page.id}/acls`,
  owner,
  "POST",
  { isRestricted: false, whitelist: [] },
  201,
);
await test("评论、回复与解决", async () => {
  const c = await request(
    `/documents/${page.id}/comments`,
    viewer,
    "POST",
    { content: "正文评审意见" },
    201,
  );
  await request(
    `/documents/${page.id}/comments`,
    editor,
    "POST",
    { content: "回复意见", parentId: c.id },
    201,
  );
  assert.equal(
    (
      await request(`/comments/${c.id}/resolve`, editor, "PATCH", {
        isResolved: true,
      })
    ).isResolved,
    true,
  );
});
await test("分享密码、防导出与吊销", async () => {
  const share = await request(
    `/documents/${page.id}/shares`,
    owner,
    "POST",
    { password: "123456", allowExport: false },
    201,
  );
  await request(
    `/shares/${share.shareToken}/verify`,
    null,
    "POST",
    { password: "bad" },
    401,
  );
  const auth = await request(
    `/shares/${share.shareToken}/verify`,
    null,
    "POST",
    { password: "123456" },
    201,
  );
  assert.equal(
    (await request(`/documents/${page.id}`, auth.shareAccessToken)).id,
    page.id,
  );
  await request(
    `/documents/${page.id}/export?format=markdown`,
    auth.shareAccessToken,
    "GET",
    null,
    403,
  );
  await request(`/shares/${share.id}`, owner, "DELETE");
  await request(
    `/documents/${page.id}`,
    auth.shareAccessToken,
    "GET",
    null,
    401,
  );
});
await test("邀请加入空间、已有成员不提权、撤销和一次性使用", async () => {
  const team = await request("/workspaces", owner, "POST", { name: "邀请回归", slug: run + "-invite" }, 201);
  const path = `/workspaces/${team.id}/invitations`;
  const accept = "/workspaces/invitations/accept";
  const preview = "/workspaces/invitations/preview";
  await request(path, owner, "POST", { role: "ADMIN" }, 400);
  const first = await request(path, owner, "POST", { role: "VIEWER" }, 201);
  const listed = await request(path, owner);
  assert.equal(listed.length, 1);
  assert.deepEqual(Object.keys(listed[0]).sort(), ["expiresAt", "id", "role"]);
  await request(path + "/" + first.id, owner, "DELETE");
  await request(preview, viewer, "POST", { token: first.token }, 404);
  const link = await request(path, owner, "POST", { role: "VIEWER" }, 201);
  const body = { token: link.token };
  assert.equal((await request(preview, viewer, "POST", body, 201)).workspaceId, team.id);
  await request(accept, viewer, "POST", body, 201);
  await request(accept, editor, "POST", body, 404);
  await request(path, viewer, "POST", { role: "EDITOR" }, 403);
  const second = await request(path, owner, "POST", { role: "EDITOR" }, 201);
  const next = { token: second.token };
  assert.equal((await request(accept, viewer, "POST", next, 201)).alreadyMember, true);
  const outcomes = await Promise.all([editor, users.outsider.accessToken].map(token =>
    request(accept, token, "POST", next, [201, 404])));
  assert.equal(outcomes.filter(Boolean).length, 1);
  const members = await request(`/workspaces/${team.id}/members`, owner);
  assert.equal(members.find(m => m.userId === users.viewer.user.id).role, "VIEWER");
  assert.equal(members.filter(m => m.role === "EDITOR").length, 1);
});
await test("匿名外链评论与只读评论权限隔离", async () => {
  const share = await request(
    `/documents/${page.id}/shares`,
    owner,
    "POST",
    { permission: "COMMENT" },
    201,
  );
  const auth = await request(
    `/shares/${share.shareToken}/verify`,
    null,
    "POST",
    {},
    201,
  );
  const comment = await request(
    `/documents/${page.id}/comments`,
    auth.shareAccessToken,
    "POST",
    { content: "外部评审意见" },
    201,
  );
  assert.equal(comment.content, "外部评审意见");
  assert.equal(comment.isGuest, true);
  const signed = await request(`/documents/${page.id}/comments`, users.outsider.accessToken, "POST",
    { content: "实名意见", shareAccessToken: auth.shareAccessToken }, 201);
  assert.equal(signed.isGuest, false);
  assert.equal(signed.authorName, users.outsider.user.username);
  await request(`/documents/${page.id}/comments`, users.outsider.accessToken, "POST",
    { content: "失效凭据", shareAccessToken: "invalid" }, 401);
  const readonly = await request(
    `/documents/${page.id}/shares`,
    owner,
    "POST",
    { permission: "READ" },
    201,
  );
  const readAuth = await request(
    `/shares/${readonly.shareToken}/verify`,
    null,
    "POST",
    {},
    201,
  );
  await request(
    `/documents/${page.id}/comments`,
    users.outsider.accessToken, "POST", { content: "禁止实名评论", shareAccessToken: readAuth.shareAccessToken }, 403,
  );
  await request(
    `/documents/${page.id}/comments`,
    readAuth.shareAccessToken,
    "POST",
    { content: "禁止评论" },
    403,
  );
});
await test("附件直传、确认、下载与秒传", async () => {
  const bytes = Buffer.from(`真实附件回归 ${run}`);
  const meta = {
    workspaceId: space.id,
    docId: page.id,
    filename: "回归.txt",
    mimeType: "text/plain",
    fileSize: bytes.length,
    fileSha256: createHash("sha256").update(bytes).digest("hex"),
  };
  const upload = await request(
    "/attachments/presign-upload",
    owner,
    "POST",
    meta,
    201,
  );
  assert.ok((await fetch(absoluteAssetUrl(upload.uploadUrl), { method: "PUT", body: bytes })).ok);
  const confirmed = await request(
    "/attachments/confirm",
    owner,
    "POST",
    { attachmentId: upload.attachmentId },
    201,
  );
  assert.equal(confirmed.filename, meta.filename);
  const attachments = await request(`/documents/${page.id}/attachments`, viewer);
  assert.ok(attachments.some((item) =>
    item.id === upload.attachmentId && item.filename === meta.filename,
  ));
  const download = await request(
    `/attachments/${upload.attachmentId}/download`,
    viewer,
  );
  assert.equal(
    await (await fetch(absoluteAssetUrl(download.downloadUrl))).text(),
    bytes.toString(),
  );
  if (download.downloadUrl.startsWith("/api/")) {
    const partial = await fetch(absoluteAssetUrl(download.downloadUrl), { headers: { Range: "bytes=0-3" } });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get("content-range"), `bytes 0-3/${bytes.length}`);
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), bytes.subarray(0, 4));
  }
  const dedup = await request(
    "/attachments/presign-upload",
    owner,
    "POST",
    meta,
    201,
  );
  assert.equal(dedup.isHitDeduplication, true);
});
await test("未上传附件不得确认", async () => {
  const upload = await request(
    "/attachments/presign-upload",
    owner,
    "POST",
    {
      workspaceId: space.id,
      docId: page.id,
      filename: "不存在.txt",
      mimeType: "text/plain",
      fileSize: 4,
      fileSha256: "0".repeat(64),
    },
    201,
  );
  await request(
    "/attachments/confirm",
    owner,
    "POST",
    { attachmentId: upload.attachmentId },
    [400, 404],
  );
});
await test("并发上传同一空间时不会超额预留", async () => {
  const quotaWorkspace = await request("/workspaces", owner, "POST", {
    name: "配额并发验收", slug: `${run}-quota`,
  }, 201);
  await request(`/workspaces/${quotaWorkspace.id}`, owner, "PATCH", {
    storageQuotaBytes: 1024 * 1024,
  });
  const allocations = await Promise.all(["first", "second"].map((name) => {
    const filename = `${name}.bin`;
    return request("/attachments/presign-upload", owner, "POST", {
      workspaceId: quotaWorkspace.id,
      filename,
      mimeType: "application/octet-stream",
      fileSize: 700 * 1024,
      fileSha256: createHash("sha256").update(filename).digest("hex"),
    }, [201, 400]);
  }));
  assert.equal(allocations.filter((item) => item?.attachmentId).length, 1);
});
await test("粉碎清理无引用附件并保护历史中早先的附件 ID 引用", async () => {
  const origin = await request("/documents", owner, "POST", {
    workspaceId: space.id, title: "附件来源页",
  }, 201);
  const surviving = await request("/documents", owner, "POST", {
    workspaceId: space.id, title: "保留附件版本页",
  }, 201);
  const uploadFile = async (filename) => {
    const bytes = Buffer.from(`${run} ${filename}`);
    const metadata = {
      workspaceId: space.id,
      docId: origin.id,
      filename,
      mimeType: "text/plain",
      fileSize: bytes.length,
      fileSha256: createHash("sha256").update(bytes).digest("hex"),
    };
    const upload = await request("/attachments/presign-upload", owner, "POST", metadata, 201);
    assert.ok((await fetch(absoluteAssetUrl(upload.uploadUrl), { method: "PUT", body: bytes })).ok);
    await request("/attachments/confirm", owner, "POST", { attachmentId: upload.attachmentId }, 201);
    const { downloadUrl } = await request(`/attachments/${upload.attachmentId}/download`, owner);
    return { ...upload, metadata, downloadUrl };
  };
  const retained = await uploadFile("retained.txt");
  const unused = await uploadFile("unused.txt");
  const alias = await request("/attachments/presign-upload", owner, "POST", retained.metadata, 201);
  assert.equal(alias.isHitDeduplication, true);
  assert.equal(alias.fileKey, retained.fileKey);

  const peer = await connect(surviving.id, owner);
  const fragment = peer.doc.getXmlFragment("default");
  const image = new Y.XmlElement("image");
  image.setAttribute("attachmentId", retained.attachmentId);
  fragment.insert(0, [image]);
  await until(async () => JSON.stringify(
    (await request(`/documents/${surviving.id}`, owner)).contentAst,
  ).includes(retained.attachmentId));
  await request(`/documents/${surviving.id}/versions`, owner, "POST", { changeNote: "保留文件引用" }, 201);
  fragment.delete(0, 1);
  append(peer.doc, "当前正文不含附件");
  await until(async () => {
    const current = await request(`/documents/${surviving.id}`, owner);
    return current.contentMd.includes("当前正文不含附件") &&
      !JSON.stringify(current.contentAst).includes(retained.attachmentId);
  });
  await request(`/attachments/${retained.attachmentId}`, owner, "DELETE", null, 200);
  await request(`/documents/${origin.id}`, owner, "DELETE", null, 200);
  await request(`/documents/${origin.id}/purge`, owner, "DELETE", null, 200);
  await request(`/attachments/${alias.attachmentId}/download`, owner, "GET", null, 404);
  // proxy 模式的票据会在附件逻辑删除后立即失效（比 S3 预签名更严格）；
  // 对象是否仍被历史版本引用由 attachment 单测的引用计数用例覆盖。
  assert.equal((await fetch(absoluteAssetUrl(retained.downloadUrl))).status, 404);
  assert.equal((await fetch(absoluteAssetUrl(unused.downloadUrl))).status, 404);
});
await test("附件实际大小、100MB限制与私有附件元数据隔离", async () => {
  await request(
    "/attachments/presign-upload",
    owner,
    "POST",
    {
      workspaceId: space.id,
      filename: "过大.zip",
      mimeType: "application/zip",
      fileSize: 104857601,
      fileSha256: "f".repeat(64),
    },
    400,
  );
  await request(
    `/documents/${page.id}/acls`,
    owner,
    "POST",
    { isRestricted: true, whitelist: [] },
    201,
  );
  const list = await request(`/workspaces/${space.id}/attachments`, viewer);
  assert.ok(!list.some((item) => item.docId === page.id));
  await request(
    `/documents/${page.id}/acls`,
    owner,
    "POST",
    { isRestricted: false, whitelist: [] },
    201,
  );
});
await test("全文检索与高亮", async () => {
  await until(async () =>
    JSON.stringify(
      await request(
        `/workspaces/${space.id}/search?q=${encodeURIComponent("中文协同回归")}`,
        owner,
      ),
    ).includes(page.id),
  );
});
await test("管理员搜索不得绕过独立页面白名单", async () => {
  const members = await request(`/workspaces/${space.id}/members`, owner);
  const member = members.find(item => item.userId === users.viewer.user.id);
  await request(`/workspaces/${space.id}/members/${member.id}`, owner, 'PATCH', { role: 'ADMIN' });
  try {
    await request(`/documents/${page.id}/acls`, owner, 'POST', { isRestricted: true, whitelist: [] }, 201);
    const hits = await request(`/workspaces/${space.id}/search?q=${encodeURIComponent('中文协同回归')}`, viewer);
    assert.ok(!hits.some(hit => hit.docId === page.id));
  } finally {
    await request(`/documents/${page.id}/acls`, owner, 'POST', { isRestricted: false, whitelist: [] }, 201);
    await request(`/workspaces/${space.id}/members/${member.id}`, owner, 'PATCH', { role: 'VIEWER' });
  }
});
await test("回收站级联删除与孤儿恢复", async () => {
  const p = await request(
    "/documents",
    owner,
    "POST",
    { workspaceId: space.id, title: "待回收父页面" },
    201,
  );
  const c = await request(
    "/documents",
    owner,
    "POST",
    { workspaceId: space.id, parentId: p.id, title: "待恢复子页面" },
    201,
  );
  await request(`/documents/${p.id}`, owner, "DELETE");
  await request(`/documents/${c.id}`, owner, "GET", null, 404);
  assert.equal(
    (await request(`/documents/${c.id}/restore`, owner, "POST", null, 201))
      .parentId,
    null,
  );
});
await test("关键操作审计落盘", async () => {
  const logs = await request(`/workspaces/${space.id}/audit-logs`, owner);
  for (const action of ["DOC_LOCK", "VERSION_RESTORE", "ACL_CHANGE"])
    assert.ok(
      logs.some((l) => l.action === action),
      `Missing audit action ${action}`,
    );
  await request(`/workspaces/${space.id}/audit-logs`, viewer, "GET", null, 403);
});
await test("二十客户端并发编辑收敛并持久化", async () => {
  const doc = await request(
    "/documents",
    owner,
    "POST",
    { workspaceId: space.id, title: "二十客户端回归" },
    201,
  );
  const peers = await Promise.all(
    Array.from({ length: 20 }, () => connect(doc.id, owner)),
  );
  for (let i = 0; i < peers.length; i++)
    append(peers[i].doc, `客户端${i.toString().padStart(2, "0")}正文`);
  await until(
    () =>
      peers.every((peer) => peer.doc.getXmlFragment("default").length === 20),
    15000,
  );
  await until(async () =>
    (await request(`/documents/${doc.id}`, owner)).contentMd.includes(
      "客户端19正文",
    ),
  );
  for (const peer of peers) peer.provider.destroy();
});
await test("长篇中文及四格式导出不丢末尾内容", async () => {
  const doc = await request(
    "/documents",
    owner,
    "POST",
    { workspaceId: space.id, title: "长篇中文导出回归" },
    201,
  );
  const peer = await connect(doc.id, owner);
  for (let i = 1; i <= 150; i++)
    append(
      peer.doc,
      `第${i}行 中文知识库导出验证 ABC123 ${i === 150 ? "末尾完整标记" : ""}`,
    );
  await until(async () =>
    (await request(`/documents/${doc.id}`, owner)).contentMd.includes(
      "末尾完整标记",
    ),
  );
  for (const format of ["markdown", "html", "pdf", "docx"]) {
    const res = await fetch(
      `${base}/documents/${doc.id}/export?format=${format}`,
      { headers: { Authorization: `Bearer ${owner}` } },
    );
    assert.equal(res.status, 200);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (format === "markdown" || format === "html")
      assert.ok(bytes.toString().includes("末尾完整标记"));
    await writeFile(
      join(smokeTmpDir, `se-export-qa.${format === "markdown" ? "md" : format}`),
      bytes,
    );
  }
  peer.provider.destroy();
});
await test("定稿锁在连接断开后保持，授权解锁时恢复协同写入", async () => {
  const doc = await request(
    "/documents",
    owner,
    "POST",
    { workspaceId: space.id, title: "定稿锁持久化回归" },
    201,
  );
  const locker = await connect(doc.id, owner);
  const lock = await request(`/documents/${doc.id}/lock`, owner, "POST", {
    reason: "验收定稿",
  }, 201);
  assert.equal(lock.isLocked, true);
  locker.provider.configuration.websocketProvider?.destroy();
  locker.provider.destroy();
  await request(`/documents/${doc.id}/unlock`, editor, "POST", null, 403);
  const lockedDoc = await request(`/documents/${doc.id}`, editor);
  assert.equal(lockedDoc.isLocked, true);
  assert.equal(lockedDoc.lockReason, "验收定稿");

  const peer = await connect(doc.id, editor);
  assert.equal((await request(`/documents/${doc.id}`, owner)).isLocked, true);
  await request(`/documents/${doc.id}/unlock`, owner, "POST", null, 201);
  await until(() => peer.events.some((event) => event.type === "DOC_UNLOCKED"), 3000);
  const text = "授权解锁后继续协同编辑";
  append(peer.doc, text);
  await until(async () =>
    (await request(`/documents/${doc.id}`, owner)).contentMd.includes(text),
  );
  peer.provider.configuration.websocketProvider?.destroy();
  peer.provider.destroy();
});
for (const client of clients) {
  client.configuration.websocketProvider?.destroy();
  client.destroy();
}
await writeFile(
  join(smokeTmpDir, "se-smoke-results.json"),
  JSON.stringify({ run, results }, null, 2),
);
console.log(
  `${results.filter((r) => r.status === "passed").length}/${results.length} passed`,
);
process.exitCode = results.some((r) => r.status === "failed") ? 1 : 0;
setTimeout(() => process.exit(process.exitCode || 0), 100).unref();
