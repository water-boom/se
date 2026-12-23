/**
 * Start a disposable Noter stack, then run:
 *   CHROME_PATH=/path/to/chrome E2E_REPORT=/tmp/noter-e2e.json pnpm test:e2e
 * E2E_BASE_URL defaults to http://127.0.0.1:4173. Tests create synthetic users
 * and documents; never point at a real instance. E2E_FEATURES=k1,k3 opts into
 * assertions for those integrated features, not silent capability detection.
 * E2E_APP_REVISION can record a separately built app's supplied SHA. The
 * script's checkout SHA does not prove which build the origin actually serves.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { networkInterfaces } from "node:os";
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { control, element, startBrowser } from "./e2e-browser-driver.mjs";

const q = JSON.stringify;
const checks = [
  ["owner_search", "OWNER 从空间 A 搜到空间 B 的共享与自有受限正文"],
  ["editor_search", "EDITOR 跨空间正文检索命中且不显示受限页，打开后进入空间 B"],
  ["document_link", "通过实际复制的内部页面链接重新打开并刷新"],
  ["template_persistence", "从当前模板创建页面、写入手册中的环境编号并刷新"],
  ["share_link", "从分享弹窗生成外链，核对实际剪贴板、访客阅读及无登录状态"],
  ["guest_comments", "匿名访客评论、回复、解决、重开并打印 PDF"],
  ["narrow_sidebar", "窄屏侧栏覆盖画布、内容宽度不变并可关闭"],
  ["review_state", "浏览器指派维护人并核验不可变版本，门户、检索与阅读页一致", "k1"],
  ["canonical_link", "K3 从另一空间打开规范链接，验证刷新、前进和后退", "k3"],
];
const secrets = new Set();
const runId = `browser-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;
const features = new Set((process.env.E2E_FEATURES || "").split(",").map((part) => part.trim()).filter(Boolean));
const report = {
  schemaVersion: 1,
  runId,
  startedAt: new Date().toISOString(),
  checkout: gitState(),
  appRevision: /^[0-9a-f]{40}$/i.test(process.env.E2E_APP_REVISION || "") ? process.env.E2E_APP_REVISION : null,
  origin: null,
  features: [...features],
  status: "incomplete",
  phase: "configuration",
  checks: checks.map(([id, description, feature]) => ({
    id, description,
    status: feature && !features.has(feature) ? "skipped" : "not_run",
    ...(feature && !features.has(feature) && { reason: `Enable E2E_FEATURES=${feature} to require this check.` }),
  })),
  fixtures: {},
};

function gitState() {
  try {
    const git = (args) => execFileSync("git", ["--no-optional-locks", ...args], {
      cwd: new URL("..", import.meta.url), encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return { sha: git(["rev-parse", "HEAD"]), trackedChanges: Boolean(git(["status", "--porcelain", "--untracked-files=no"])) };
  } catch {
    return { sha: null, trackedChanges: null };
  }
}

function redact(message) {
  let safe = String(message ?? "Unknown failure");
  for (const secret of secrets) safe = safe.replaceAll(secret, "[redacted]");
  return safe.replace(/\/(share|session)\/[^\s"'?#)]+/g, "/$1/[redacted]").slice(0, 1000);
}

function localOrigin() {
  const url = new URL(process.env.E2E_BASE_URL || "http://127.0.0.1:4173");
  assert.ok(["http:", "https:"].includes(url.protocol) && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    && !url.username && !url.password && !url.search && !url.hash && url.pathname === "/",
  "E2E_BASE_URL must be the HTTP(S) loopback origin of a disposable Noter instance");
  return url.origin;
}

function apiClient(origin) {
  return async (route, { method = "GET", token, body, expected = 200 } = {}) => {
    const response = await fetch(`${origin}/api/v1${route}`, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body !== undefined && { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(6500),
      redirect: "error",
    });
    assert.equal(response.status, expected, `${method} ${route.split("?")[0]}`);
    return (await response.json()).data;
  };
}

async function eventually(predicate, message, timeout = 12000) {
  const end = Date.now() + timeout;
  do {
    const value = await predicate();
    if (value) return value;
    await delay(230);
  } while (Date.now() < end);
  throw new Error(`Timed out: ${message}`);
}

const record = async (id, run) => {
  const check = report.checks.find((item) => item.id === id);
  if (check.status === "skipped") return;
  report.phase = id;
  const started = Date.now();
  try {
    check.evidence = await run();
    check.status = "pass";
    console.log(`PASS ${check.description}`);
  } catch (err) {
    check.status = "fail";
    check.reason = redact(err.message);
    throw err;
  } finally {
    check.elapsedMs = Date.now() - started;
  }
};

async function seed(api) {
  async function account(role) {
    const email = `${runId}-${role}@example.test`;
    const password = randomBytes(18).toString("hex");
    secrets.add(email).add(password);
    const { tokens, user } = await api("/auth/register", {
      method: "POST", body: { email, password, username: `浏览器合成${role}` }, expected: 201,
    });
    secrets.add(tokens.accessToken).add(tokens.refreshToken);
    return { email, password, token: tokens.accessToken, id: user.id, username: user.username };
  }
  const owner = await account("owner");
  const editor = await account("editor");
  const token = owner.token;
  async function workspace(suffix, label) {
    const ws = await api("/workspaces", {
      method: "POST", token, body: { name: `${label} ${runId}`, slug: `${runId}-${suffix}` }, expected: 201,
    });
    report.fixtures[`workspace_${suffix}`] = ws.id;
    await api(`/workspaces/${ws.id}/members`, {
      method: "POST", token, body: { email: editor.email, role: "EDITOR" }, expected: 201,
    });
    return ws;
  }
  const library = await workspace("b", "验收 B · 运行手册");
  const start = await workspace("a", "验收 A · 新人工作台");
  const keyword = `noterkey${randomBytes(5).toString("hex")}`;
  const reuse = `ENV-Q1-${randomBytes(4).toString("hex").toUpperCase()}`;
  async function doc(workspace, title, text, isRestricted = false) {
    return api("/documents", {
      method: "POST", token, expected: 201,
      body: {
        workspaceId: workspace.id, title, isRestricted,
        initialAst: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
      },
    });
  }
  await doc(start, "新人任务入口", "从门户检索正文中的报错关键词。");
  const manual = await doc(library, "适用手册：开通测试环境", `报错：${keyword}。适用环境编号：${reuse}。`);
  const privatePage = await doc(library, "受限内部记录（合成）", `内部同词样本：${keyword}。`, true);
  report.fixtures.manual = manual.id;
  report.fixtures.restricted = privatePage.id;
  for (const document of [manual, privatePage]) {
    await api(`/documents/${document.id}/lock`, {
      method: "POST", token, expected: 201, body: { reason: "合成验收定稿" },
    });
  }
  const search = (actor) => api(`/search?q=${encodeURIComponent(keyword)}&isLocked=true`, { token: actor.token });
  // Positive control makes "not shown to EDITOR" meaningful, even with asynchronous indexing.
  await eventually(async () => {
    const hits = await search(owner);
    return [manual, privatePage].every(({ id }) => hits.some((hit) => hit.docId === id));
  }, "owner's search index contains both synthetic documents");
  return { owner, editor, start, library, keyword, reuse, manual, privatePage, search };
}

const switcher = element('button[aria-label="Noter 空间切换"]');
const editorBody = "#main-content .tiptap.ProseMirror";
const dialog = '[role="dialog"]';
const button = (name, scope = "") => control(`${scope ? `${scope} ` : ""}button`, name);
const contains = (selector, text) => `(${element(selector)})?.innerText.includes(${q(text)})`;

async function switchTo(page, workspace) {
  await page.waitFor(`Boolean(${switcher})`, "workspace switcher");
  const selected = `(${switcher})?.title === ${q(workspace.name)}`;
  if (!await page.evaluate(selected)) {
    await page.click(switcher, "workspace switcher");
    const menuItem = element('[role="menuitem"][title=' + q(workspace.name) + ']');
    await page.click(menuItem, "synthetic workspace menu item");
  }
  await page.waitFor(selected, "correct active workspace");
}

async function login(page, origin, user, workspace) {
  await page.send("Page.bringToFront");
  await page.navigate(origin);
  await page.fill(element('form input[type="email"]'), user.email, "login email");
  await page.fill(element('form input[type="password"]'), user.password, "login password");
  await page.click(element('form button[type="submit"]'), "sign in");
  await switchTo(page, workspace);
  await page.waitFor(contains("#main-content", "知识库首页"), "workspace portal");
}

async function searchBody(page, keyword) {
  const searchButton = `(${button("全局检索知识库", "#main-content")} || ${button("全局检索", "#main-content")})`;
  await page.click(searchButton, "portal global search");
  await page.click(button("全部空间", dialog), "all workspace search tab");
  await page.click(button("筛选", dialog), "open search filters");
  await page.click(button("仅看已定稿", dialog), "locked documents search filter");
  await page.fill(element(`${dialog} input[aria-label="搜索知识库"], ${dialog} input[role="combobox"]`), keyword, "search body text");
}

function searchRow(doc) {
  return element(`${dialog} [role="option"][data-value="${doc.workspaceId}:${doc.id}"]`);
}

async function readDocument(page, workspace, title, marker) {
  await page.waitFor(`(${switcher})?.title === ${q(workspace.name)}`, "workspace containing opened document");
  await page.waitFor(`document.title.includes(${q(title)}) && ${contains(editorBody, marker)}`, "correct page title and body");
}

async function assertSingleBodyMarker(page, marker) {
  const copies = await page.evaluate(`((${element(editorBody)})?.innerText ?? "").split(${q(marker)}).length - 1`);
  assert.equal(copies, 1, "Reader must show the persisted manual's environment marker exactly once");
}

async function copyInternalLink(page) {
  await page.click(button("更多文稿操作", "#main-content"), "page actions menu");
  await page.click(control('[role="menuitem"]', "复制页面链接"), "copy internal page link");
  await page.waitFor(contains("body", "已复制页面链接"), "internal link copied");
  return new URL(await page.readClipboard());
}

function documentLink(origin, doc, canonical = false) {
  const url = new URL(origin);
  if (canonical) url.searchParams.set("workspaceId", doc.workspaceId);
  url.searchParams.set("docId", doc.id);
  return url.href;
}

async function openPortal(page, origin, workspace) {
  const url = new URL(origin);
  if (features.has("k3")) url.searchParams.set("workspaceId", workspace.id);
  else url.searchParams.set("view", "dashboard");
  // In legacy builds the async boot may reapply ?docId= from the last reload.
  // Use the application's explicit portal route rather than racing a cached reader.
  await page.navigate(url.href);
  await switchTo(page, workspace);
  await page.waitFor(contains("#main-content", "知识库首页"), "workspace portal");
}

async function main() {
  assert.ok([...features].every((feature) => ["k1", "k3"].includes(feature)), "Unknown E2E_FEATURES entry");
  const origin = localOrigin();
  report.origin = origin;
  const api = apiClient(origin);
  report.phase = "health";
  const health = await fetch(`${origin}/health`, { signal: AbortSignal.timeout(5000), redirect: "error" });
  assert.ok(health.ok && (await health.json()).data?.status === "ok", "Start an isolated Noter instance with /health, /api and /collab proxy routes");

  report.phase = "browser_startup";
  let browser;
  try {
    browser = await startBrowser();
    report.browser = browser.version;
    report.phase = "fixture_setup";
    const { owner, editor, start, library, keyword, reuse, manual, privatePage, search } = await seed(api);
    const ownerPage = await browser.newPage();
    const editorPage = await browser.newPage({ clipboardOrigin: origin });
    await editorPage.send("Network.enable");
    const sockets = new Set();
    let upgradedCount = 0;
    editorPage.on("Network.webSocketCreated", ({ requestId, url }) => {
      if (new URL(url).pathname.startsWith("/collab")) sockets.add(requestId);
    });
    editorPage.on("Network.webSocketHandshakeResponseReceived", ({ requestId, response }) => {
      if (response.status === 101 && sockets.has(requestId)) upgradedCount++;
    });

    await record("owner_search", async () => {
      await login(ownerPage, origin, owner, start);
      await searchBody(ownerPage, keyword);
      for (const doc of [manual, privatePage]) {
        await ownerPage.waitFor(`(${searchRow(doc)})?.innerText.includes(${q(doc.title)})`, "owner search positive control");
      }
      return { role: "OWNER", workspaceId: start.id, resultIds: [manual.id, privatePage.id] };
    });
    await record("editor_search", async () => {
      await login(editorPage, origin, editor, start);
      await searchBody(editorPage, keyword);
      const row = searchRow(manual);
      await editorPage.waitFor(`(${row})?.innerText.includes(${q(manual.title)}) && (${row})?.innerText.includes(${q(library.name)})`,
        "cross-space result shows the correct page and source space");
      const hits = await search(editor);
      assert.ok(hits.some((hit) => hit.docId === manual.id), "Authorized result missing from editor search");
      assert.ok(!hits.some((hit) => hit.docId === privatePage.id), "Restricted fixture appeared in editor search API");
      assert.ok(await editorPage.evaluate(`!(${searchRow(privatePage)}) && !(${element(dialog)})?.innerText.includes(${q(privatePage.title)})`),
        "Restricted fixture appeared in editor search UI");
      await editorPage.click(row, "shared cross-space search result");
      await readDocument(editorPage, library, manual.title, reuse);
      return { role: "EDITOR", fromWorkspaceId: start.id, workspaceId: library.id, documentId: manual.id };
    });
    await record("document_link", async () => {
      const link = await copyInternalLink(editorPage);
      assert.ok(link.origin === origin && link.pathname === "/" && link.searchParams.get("docId") === manual.id,
        "Clipboard did not contain the expected internal page URL");
      await editorPage.navigate(link.href);
      await readDocument(editorPage, library, manual.title, reuse);
      await editorPage.reload();
      await readDocument(editorPage, library, manual.title, reuse);
      return { workspaceId: library.id, documentId: manual.id, clipboard: true, refreshed: true };
    });
    let created;
    const title = `环境申请纪要 ${runId}`;
    await record("template_persistence", async () => {
      await openPortal(editorPage, origin, library);
      await editorPage.click(button("新建页面", "#main-content"), "open the portal's real creation actions");
      await editorPage.click(control('[role="menuitem"]', "按模板创建页面"), "open current template picker");
      const templateTitle = "团队会议纪要";
      const card = `[...document.querySelectorAll(${q(`${dialog} button[aria-pressed]`)})].find(
        el => [...el.querySelectorAll('div')].some(title => title.textContent.trim() === ${q(templateTitle)}))`;
      await editorPage.click(card, "meeting minutes template card");
      await editorPage.waitFor(`(${card})?.getAttribute('aria-pressed') === 'true'`, "meeting template selected");
      const titleField = `[...document.querySelectorAll(${q(`${dialog} label`)})]
        .find(label => label.textContent.trim().startsWith('页面标题'))?.control`;
      await editorPage.fill(titleField, title, "optional page title");
      const before = upgradedCount;
      await editorPage.click(button("使用此模板创建", dialog), "create from selected template");
      const heading = "三、后续行动待办";
      await readDocument(editorPage, library, title, heading);
      await eventually(() => upgradedCount > before, "new document collaboration WebSocket upgraded");
      const tree = await api(`/workspaces/${library.id}/tree`, { token: editor.token });
      created = tree.find((item) => item.title === title);
      assert.ok(created?.id, "Created page is not in the library's tree");
      report.fixtures.created = created.id;
      const createdDetail = await api(`/documents/${created.id}`, { token: editor.token });
      assert.ok(createdDetail.createdBy === editor.id && createdDetail.workspaceId === library.id, "The editor did not create the page in space B");

      const body = element(`${editorBody}[contenteditable="true"]`);
      if (!await editorPage.evaluate(`Boolean(${body})`)) {
        await editorPage.click(button("进入编辑模式", "#main-content"), "enter page editing mode");
      }
      await editorPage.waitFor(`Boolean(${body})`, "editable document body");
      // Append to the first template paragraph without selecting/replacing its content.
      await editorPage.evaluate(`(() => {
        const body = ${body};
        const range = document.createRange();
        range.selectNodeContents(body.querySelector('p'));
        range.collapse(false);
        body.focus();
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      })()`);
      await editorPage.send("Input.insertText", { text: ` 验收引用手册环境 ${reuse}` });
      const persisted = await eventually(async () => {
        const doc = await api(`/documents/${created.id}`, { token: editor.token });
        return doc.contentMd.includes(reuse) && doc;
      }, "template page content is durable");
      assert.ok(persisted.contentMd.includes("一、基本信息") && persisted.contentMd.includes(heading),
        "Saved template page lost headings after the edit");
      await editorPage.navigate(documentLink(origin, { ...created, workspaceId: library.id }, features.has("k3")));
      await editorPage.reload();
      await readDocument(editorPage, library, title, reuse);
      await editorPage.waitFor(contains(editorBody, heading), "template is intact after reload");
      return { workspaceId: library.id, documentId: created.id, retainedTemplateHeading: heading, refreshed: true };
    });

    let guestPage;
    await record("share_link", async () => {
      await editorPage.click(element('#main-content button[title="分享与访问权限"]'), "sharing dialog");
      await editorPage.click(button("生成分享链接", dialog), "generate public share");
      const copy = button("复制链接", dialog);
      await editorPage.click(copy, "copy share URL");
      await editorPage.waitFor(`Boolean(${button("已复制链接", dialog)})`, "share link copied");
      const link = new URL(await editorPage.readClipboard(dialog));
      const [share] = await api(`/documents/${created.id}/shares`, { token: editor.token });
      assert.ok(share?.shareToken, "Share was not created");
      secrets.add(share.shareToken);
      const localAddress = Object.values(networkInterfaces()).flat().some(
        address => address && !address.internal && address.address === link.hostname,
      );
      assert.ok(localAddress && link.protocol === new URL(origin).protocol && link.port === new URL(origin).port
        && link.pathname === `/share/${share.shareToken}` && !link.search && !link.hash,
        "Clipboard did not contain the expected share URL");
      await editorPage.click(button("关闭分享设置", dialog), "close sharing dialog");
      await editorPage.navigate(origin + link.pathname);
      await editorPage.click(control("header a", "进入编辑"), "open shared page with member edit permissions");
      await editorPage.waitFor('document.querySelector(".ProseMirror")?.isContentEditable === true',
        "member can edit the original document");
      assert.equal(await editorPage.evaluate('new URLSearchParams(location.search).get("docId")'), created.id);
      guestPage = await browser.newPage();
      await guestPage.send("Page.bringToFront");
      await guestPage.navigate(link.href);
      await guestPage.waitFor(contains("article", reuse), "public reader contains the saved template result");
      assert.ok(await guestPage.evaluate('localStorage.getItem("syncnote_access_token") === null'), "Guest page unexpectedly has a login");
      await guestPage.waitFor(`Boolean(${button("登录 / 注册")})`, "guest can sign in from the reader");
      assert.ok(!await guestPage.evaluate(`Boolean(${control("header a", "进入编辑")})`), "Guest has an edit action");
      return { documentId: created.id, clipboard: true, guestWithoutLogin: true, memberCanEdit: true };
    });
    await record("guest_comments", async () => {
      const share = await api(`/documents/${created.id}/shares`, {
        token: editor.token, method: "POST", expected: 201, body: { permission: "COMMENT", allowExport: true },
      });
      secrets.add(share.shareToken);
      await guestPage.navigate(`${origin}/share/${share.shareToken}`);
      const discussion = 'section[aria-label="分享讨论"]';
      const field = (name) => `(${control(`${discussion} label`, name)})?.control`;
      await guestPage.fill(field("访客昵称（可选）"), "合成访客", "visitor display name");
      await guestPage.fill(field("评论内容"), "外链评论回归", "new public comment");
      // Browser can see a form before the chapter's discussion load is complete.
      await guestPage.waitFor(
        'Boolean(' + button('刷新讨论', discussion) + ') && !(' + button('刷新讨论', discussion) + ').disabled',
        "the chapter discussion has loaded",
      );
      await guestPage.click(button("发表评论", discussion), "publish public comment");
      try {
        await guestPage.waitFor(contains(discussion, "外链评论回归"), "new public comment visible");
      } catch (error) {
        const state = await guestPage.evaluate(
          '(() => { const root = document.querySelector(' + q(discussion) + '); '
            + 'return [Boolean(root), Boolean(root?.querySelector(\'[role="alert"]\')), '
            + 'Boolean(root?.querySelector(\'[role="status"]\')), root?.querySelector("textarea")?.value.length || 0]; })()',
        );
        throw new Error(error.message + ' (discussion/error/loading/draftLength=' + state.join('/') + ')');
      }
      await guestPage.click(button("回复", discussion), "reply to public comment");
      await guestPage.fill(element(`${discussion} input[placeholder="输入回复内容…"]`), "外链回复回归", "public reply");
      await guestPage.click(button("发送", discussion), "publish public reply");
      await guestPage.waitFor(contains(discussion, "外链回复回归"), "public reply visible");
      await guestPage.click(button("标记解决", discussion), "resolve public comment");
      await guestPage.click(button("重新打开", discussion), "reopen public comment");
      await guestPage.waitFor(`Boolean(${button("标记解决", discussion)})`, "comment can be resolved again");
      const { data } = await guestPage.send("Page.printToPDF", { preferCSSPageSize: true });
      const pdf = Buffer.from(data, "base64");
      assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
      if (process.env.E2E_PRINT_FILE) await writeFile(process.env.E2E_PRINT_FILE, pdf, { mode: 0o600 });
      return { documentId: created.id, printedPdfHeader: true };
    });
    await record("narrow_sidebar", async () => {
      await editorPage.send("Page.bringToFront");
      await editorPage.send("Emulation.setTouchEmulationEnabled", { enabled: true });
      await editorPage.viewport(390, 844, true);
      const sidebar = element("#noter-left-sidebar");
      await editorPage.waitFor(`Boolean(${sidebar})`, "responsive sidebar");
      if (await editorPage.evaluate(`(${sidebar}).getAttribute("aria-hidden") !== "true"`)) {
        await editorPage.click(button("收起侧边栏", "aside"), "collapse sidebar on mobile");
      }
      await editorPage.waitFor(`(${sidebar}).getAttribute("aria-hidden") === "true"`, "initial sidebar is collapsed");
      const before = await editorPage.evaluate('document.querySelector("#main-content").clientWidth');
      await editorPage.click(button("展开侧边栏", "#main-content"), "expand sidebar on mobile");
      await editorPage.waitFor(`(${sidebar}).getAttribute("aria-hidden") === "false"`, "sidebar expanded");
      assert.equal(await editorPage.evaluate(`getComputedStyle(${sidebar}).position`), "fixed");
      assert.equal(await editorPage.evaluate('document.querySelector("#main-content").clientWidth'), before);
      const backdrop = await editorPage.waitFor(`(() => {
        const x = innerWidth - 5, y = innerHeight / 2;
        return document.elementFromPoint(x, y)?.matches('.sn-sidebar-backdrop') ? { x, y } : null;
      })()`, "sidebar backdrop");
      await editorPage.mouseClick(backdrop.x, backdrop.y);
      await editorPage.waitFor(`(${sidebar}).getAttribute("aria-hidden") === "true"`, "backdrop closed sidebar");
      const widths = [[320, 568], [390, 844], [844, 390]];
      for (const [width, height] of widths) {
        await editorPage.viewport(width, height, true);
        await editorPage.waitFor(`(() => {
          const bar = document.querySelector(".noter-docbar");
          if (!bar || bar.scrollWidth > bar.clientWidth || document.documentElement.scrollWidth > innerWidth) return false;
          const controls = Array.from(bar.querySelectorAll("button")).filter(button => button.offsetWidth);
          return controls.some(button => button.getAttribute("aria-label") === "展开侧边栏") &&
            controls.every(button => {
              const box = button.getBoundingClientRect();
              return box.left >= 0 && box.right <= innerWidth &&
                button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
            });
        })()`, `touch controls are reachable at ${width}x${height}`);
        if (width === 320) {
          await editorPage.click(button("更多文稿操作", "#main-content"), "mobile document actions");
          await editorPage.click(control('[role="menuitem"]', "文档附件资产"), "open attachments from compact menu");
          await editorPage.click(button("关闭文档附件"), "close mobile attachments");
          await editorPage.click(button("展开侧边栏", "#main-content"), "open compact navigation");
          await editorPage.click(button("收起侧边栏", "aside"), "close compact navigation");
        }
      }
      await editorPage.send("Emulation.setTouchEmulationEnabled", { enabled: false });
      await editorPage.viewport(1280, 800);
      return { viewport: "390x844", contentWidth: before, touchViewports: widths };
    });

    await record("review_state", async () => {
      const route = `/documents/${manual.id}/knowledge-review`;
      const auth = { token: owner.token };
      const panel = "section[aria-labelledby]";
      const summary = control(`${panel} summary`, "管理维护与核验");
      const heading = control(`${panel} h2`, "知识核验");
      assert.equal((await api(route, auth)).knowledgeReview.status, "UNVERIFIED");
      await ownerPage.send("Page.bringToFront");
      await ownerPage.click(searchRow(manual), "owner opens unverified source document");
      await readDocument(ownerPage, library, manual.title, reuse);
      await ownerPage.waitFor(`(${heading})?.closest('section')?.innerText.includes("未核验")`, "UNVERIFIED in reader");
      await ownerPage.click(summary, "review management");
      await ownerPage.click(element(`${panel} button[aria-label="指派维护人"]`), "open maintainer list");
      await ownerPage.click(control('[role="option"]', owner.username), "choose eligible owner");
      await ownerPage.click(button("保存维护人", panel), "save maintainer selection");
      await ownerPage.waitFor(`(${heading})?.closest('section')?.innerText.includes("维护人设置已保存")`, "maintainer saved in the reader");
      const { reviewableSnapshotId, knowledgeReview } = await api(route, auth);
      assert.equal(knowledgeReview.maintainerId, owner.id, "Selected owner is the saved maintainer");
      assert.ok(reviewableSnapshotId, "No matching persisted snapshot is eligible for review");
      await ownerPage.click(button("确认仍有效（90 天）", panel), "confirm saved snapshot is still valid");
      await ownerPage.waitFor(`(${heading})?.closest('section')?.innerText.includes("已核验")`, "owner reader is VERIFIED");
      const editorReview = await api(route, { token: editor.token });
      assert.equal(editorReview.knowledgeReview.status, "VERIFIED");
      assert.equal(editorReview.canRecordReview, false, "Editor without maintainer assignment cannot record a review");

      const verifiedReader = `(${heading})?.closest('section')?.innerText.includes("已核验")`;
      const coldReader = await browser.newPage();
      await login(coldReader, origin, editor, start);
      await searchBody(coldReader, keyword);
      await coldReader.click(searchRow(manual), "verified source in clean editor profile");
      await readDocument(coldReader, library, manual.title, reuse);
      await coldReader.waitFor(verifiedReader, "verified status in a clean reader");
      await assertSingleBodyMarker(coldReader, reuse);

      await editorPage.send("Page.bringToFront");
      await editorPage.navigate(origin);
      await switchTo(editorPage, start);
      await searchBody(editorPage, keyword);
      const row = searchRow(manual);
      await editorPage.waitFor(`(${row})?.innerText.includes("已核验")`, "review status is visible in search result");
      await editorPage.click(row, "verified source document search result");
      await readDocument(editorPage, library, manual.title, reuse);
      await editorPage.waitFor(verifiedReader, "review status is visible in editor's reader");
      await assertSingleBodyMarker(editorPage, reuse);
      // Use the same context and retained client data so that rejoining cannot hide duplicate Y.js content.
      await editorPage.reload();
      await readDocument(editorPage, library, manual.title, reuse);
      await editorPage.waitFor(verifiedReader, "review status after reloading the same reader");
      await assertSingleBodyMarker(editorPage, reuse);
      await openPortal(editorPage, origin, library);
      const catalog = '#main-content section[aria-label="知识目录"]';
      const expand = button("浏览知识目录", catalog);
      const verifiedTab = button("已核验知识", catalog);
      await editorPage.waitFor(`Boolean(${expand} || (${verifiedTab})?.getClientRects().length)`, "catalog ready");
      if (await editorPage.evaluate(`Boolean(${expand})`)) {
        await editorPage.click(expand, "expand knowledge catalog");
      }
      await editorPage.click(verifiedTab, "show only verified sources in the knowledge index");
      await editorPage.waitFor(
        (` (${verifiedTab})?.getAttribute("aria-pressed") === "true" && ${contains('section[aria-label="知识目录"]', manual.title)} `),
        "verified source appears in the library portal",
      );
      return { documentId: manual.id, snapshotId: reviewableSnapshotId, state: "VERIFIED",
        recordedVia: "browser", surfaces: ["portal", "search", "reader"], bodyMarkerOccurrences: 1,
        readerProfiles: ["cold", "previously_opened_and_reloaded"] };
    });
    await record("canonical_link", async () => {
      await editorPage.navigate(origin);
      await switchTo(editorPage, start);
      await searchBody(editorPage, keyword);
      await editorPage.click(searchRow(manual), "cross-space search result");
      await readDocument(editorPage, library, manual.title, reuse);
      const matches = `new URLSearchParams(location.search).get('workspaceId') === ${q(library.id)} &&
        new URLSearchParams(location.search).get('docId') === ${q(manual.id)}`;
      await editorPage.waitFor(matches, "cross-space result updated the canonical address");
      const link = await copyInternalLink(editorPage);
      assert.ok(link.origin === origin && link.pathname === "/" && link.searchParams.get("workspaceId") === library.id &&
        link.searchParams.get("docId") === manual.id, "Clipboard did not include the canonical destination space and page");
      // History uses the browser itself, including same-document pushState entries.
      await editorPage.evaluate("history.back()");
      await editorPage.waitFor(`!(${matches}) && (${switcher})?.title === ${q(start.name)}`, "Back restores the source workspace");
      await editorPage.evaluate("history.forward()");
      await readDocument(editorPage, library, manual.title, reuse);
      await editorPage.waitFor(matches, "Forward restores the destination URL");
      await editorPage.reload();
      await readDocument(editorPage, library, manual.title, reuse);
      await assertSingleBodyMarker(editorPage, reuse);
      await editorPage.navigate(origin);
      await switchTo(editorPage, start);
      await editorPage.navigate(link.href);
      await readDocument(editorPage, library, manual.title, reuse);
      await assertSingleBodyMarker(editorPage, reuse);
      return { startWorkspaceId: start.id, workspaceId: library.id, documentId: manual.id,
        canonicalSearchUrl: true, backForward: true, linkFromDifferentActiveWorkspace: true, refreshed: true };
    });
    report.phase = "complete";
    report.status = "pass";
  } finally {
    try {
      await browser?.close();
    } catch {
      report.cleanup = "Temporary browser profile could not be removed";
    }
  }
}

try {
  await main();
} catch (error) {
  report.status = report.checks.some((check) => check.status === "fail") ? "fail" : "incomplete";
  report.failure = { phase: report.phase, reason: redact(error.message) };
  if (error.startupDiagnostic) report.failure.chromeStartupStderr = error.startupDiagnostic;
  console.error(`${report.status.toUpperCase()} [${report.phase}]: ${report.failure.reason}`);
  if (report.failure.chromeStartupStderr) console.error(report.failure.chromeStartupStderr);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  if (process.env.E2E_REPORT) {
    try {
      await writeFile(process.env.E2E_REPORT, JSON.stringify(report, null, 2) + "\n", { mode: 0o600 });
    } catch {
      console.error("Could not write E2E_REPORT");
      process.exitCode = 1;
    }
  }
  const required = report.checks.filter((check) => check.status !== "skipped");
  console.log(`${required.filter((check) => check.status === "pass").length}/${required.length} required browser checks passed`);
}
