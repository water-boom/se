import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.msgId = 1;
    this.pending = new Map();
    this.eventListeners = new Map();
  }

  async connect(enablePageDomains = true) {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });

    this.ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.id && this.pending.has(data.id)) {
          const { resolve, reject } = this.pending.get(data.id);
          this.pending.delete(data.id);
          if (data.error) {
            reject(new Error(data.error.message || JSON.stringify(data.error)));
          } else {
            resolve(data.result);
          }
        } else if (data.method) {
          const listeners = this.eventListeners.get(data.method) || [];
          for (const fn of listeners) {
            fn(data.params);
          }
        }
      } catch (err) {
        console.error("Error parsing CDP message:", err);
      }
    };

    // Enable basic domains
    if (enablePageDomains) {
      await this.send("Page.enable");
      await this.send("Runtime.enable");
      await this.send("DOM.enable");
    }
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.msgId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(event, handler) {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, []);
    }
    this.eventListeners.get(event).push(handler);
  }

  async evaluate(expression, awaitPromise = true) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise,
    });
    if (res.exceptionDetails) {
      throw new Error(`JS Exception: ${res.exceptionDetails.text} (${res.exceptionDetails.exception?.description || ""})`);
    }
    return res.result?.value;
  }

  async waitFor(fnExpr, timeoutMs = 15000, intervalMs = 200) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const val = await this.evaluate(fnExpr);
        if (val) return val;
      } catch (e) {
        // Retry
      }
      await new Promise((r) => setTimeout(r, intervalMs));
    }
    throw new Error(`Timeout waiting for condition: ${fnExpr}`);
  }

  async setViewport(width, height, isMobile = false) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: isMobile,
    });
    await this.evaluate(`window.dispatchEvent(new Event('resize'))`);
    await new Promise((r) => setTimeout(r, 120));
  }

  async mouseClick(x, y) {
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
    await new Promise((r) => setTimeout(r, 30));
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
  }

  async doubleClick(x, y) {
    await this.mouseClick(x, y);
    await new Promise((r) => setTimeout(r, 50));
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount: 2,
    });
    await new Promise((r) => setTimeout(r, 30));
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      clickCount: 2,
    });
  }

  close() {
    if (this.ws) {
      this.ws.close();
    }
  }
}

const origin = new URL(process.env.E2E_BASE_URL || "http://127.0.0.1:4173").origin;
const host = new URL(origin).hostname;
if (!["localhost", "127.0.0.1", "[::1]"].includes(host) && process.env.E2E_ALLOW_REMOTE !== "1") {
  throw new Error("E2E only uses local services by default. Set E2E_ALLOW_REMOTE=1 for an isolated LAN test instance.");
}

function chromeExecutable() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const platformCandidates = {
    darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium"],
    win32: [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA]
      .filter(Boolean).map((directory) => path.join(directory, "Google", "Chrome", "Application", "chrome.exe")),
    linux: ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"],
  };
  const executable = (platformCandidates[process.platform] || []).find(existsSync);
  if (!executable) throw new Error("Chrome or Chromium was not found. Set CHROME_PATH to its executable.");
  return executable;
}

async function api(route, { method = "GET", token, body, expected = 200 } = {}) {
  const response = await fetch(`${origin}/api/v1${route}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(6000),
  });
  const result = await response.json();
  assert.equal(response.status, expected, `${method} ${route}`);
  return result.data;
}

async function run() {
  const profile = await mkdtemp(path.join(tmpdir(), "noter-chrome-"));
  let chrome;
  let cdp;
  const results = [];
  const check = async (name, work) => {
    await work();
    results.push(name);
    console.log(`PASS ${name}`);
  };

  try {
    const health = await fetch(`${origin}/health`, { signal: AbortSignal.timeout(5000) });
    assert.ok(health.ok, "Start a Noter instance with /health, /api and /collab proxy routes first");
    chrome = spawn(chromeExecutable(), [
      "--headless", "--no-first-run", "--no-default-browser-check", "--no-proxy-server",
      "--disable-background-networking", "--remote-debugging-port=0",
      `--user-data-dir=${profile}`, "about:blank",
    ], { stdio: "ignore" });
    let launchError;
    chrome.once("error", (error) => { launchError = error; });
    let debugPort;
    for (let attempt = 0; attempt < 60 && !debugPort; attempt += 1) {
      if (launchError) throw launchError;
      if (chrome.exitCode !== null) throw new Error("Chrome exited while starting");
      const activePort = await readFile(path.join(profile, "DevToolsActivePort"), "utf8").catch(() => null);
      debugPort = activePort?.split("\n")[0];
      if (!debugPort) await delay(100);
    }
    assert.ok(debugPort, "Chrome did not start its debugger");
    const debugUrl = `http://127.0.0.1:${debugPort}`;
    const tab = await (await fetch(`${debugUrl}/json/new?about:blank`, { method: "PUT" })).json();
    cdp = new CDPClient(tab.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Network.enable");
    const upgrades = [];
    cdp.on("Network.webSocketHandshakeResponseReceived", ({ response }) => upgrades.push(response.status));
    await cdp.setViewport(1280, 800);

    const runId = `browser-${Date.now().toString(36)}`;
    const email = `${runId}@example.test`;
    const password = randomBytes(18).toString("hex");
    const { tokens } = await api("/auth/register", {
      method: "POST", body: { email, password, username: "浏览器回归" }, expected: 201,
    });
    const token = tokens.accessToken;
    const workspace = await api("/workspaces", {
      method: "POST", token, body: { name: runId, slug: runId }, expected: 201,
    });

    const clickable = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
    const namedButton = (name) => `[...document.querySelectorAll('button')].find(button=>button.innerText.trim()===${JSON.stringify(name)})`;
    const click = async (target, page = cdp) => {
      await page.waitFor(`Boolean(${target})`);
      await page.evaluate(`(${target}).scrollIntoView({block:'nearest'})`);
      const point = await page.waitFor(`(() => {
        const button = ${target};
        if (!button || button.disabled) return null;
        const { x, y, width, height } = button.getBoundingClientRect();
        const center = { x: x + width / 2, y: y + height / 2 };
        return width && height && button.contains(document.elementFromPoint(center.x, center.y)) ? center : null;
      })()`, 8000, 50);
      await page.mouseClick(point.x, point.y);
    };
    const setInput = async (selector, value, page = cdp) => {
      await page.evaluate(`(() => {
        const element = document.querySelector(${JSON.stringify(selector)});
        element.focus();
        const type = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
        Object.getOwnPropertyDescriptor(type.prototype, 'value').set.call(element, ${JSON.stringify(value)});
        element.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
    };

    await check("从浏览器登录并打开正确工作空间", async () => {
      await cdp.send("Page.navigate", { url: origin });
      await cdp.waitFor('Boolean(document.querySelector("input[type=email]"))');
      await setInput('input[type=email]', email);
      await setInput('input[type=password]', password);
      await click(clickable('form button[type=submit]'));
      await cdp.waitFor(`document.body.innerText.includes(${JSON.stringify(workspace.name)})`);
    });

    let created;
    await check("通过模板建文档并连接协同", async () => {
      await cdp.send("Page.bringToFront");
      await cdp.evaluate(`(() => {
        const button = [...document.querySelectorAll('button')].find(item =>
          /新建|创建/.test(item.getAttribute('aria-label') || item.title || item.innerText) &&
          /文稿|知识库|文档|页面/.test(item.getAttribute('aria-label') || item.title || item.innerText));
        if (!button) throw new Error('找不到新建文稿入口');
        button.click();
      })()`);
      await cdp.waitFor('Boolean(document.querySelector("[role=dialog] select"))');
      const title = `会议纪要 ${runId}`;
      await setInput('[role=dialog] input[required]', title);
      await cdp.evaluate(`(() => {
        const input = document.querySelector('[role=dialog] select');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(input,'meeting');
        input.dispatchEvent(new Event('change',{bubbles:true}));
      })()`);
      await click(namedButton("创建文稿"));
      await cdp.waitFor('Boolean(document.querySelector(".tiptap.ProseMirror")?.textContent.includes("后续行动"))');
      assert.ok(upgrades.includes(101), "The editor did not upgrade to a WebSocket");
      const tree = await api(`/workspaces/${workspace.id}/tree`, { token });
      created = tree.find((document) => document.title === title);
      assert.ok(created?.id, "The saved document did not appear in the workspace tree");
      const document = await api(`/documents/${created.id}`, { token });
      assert.match(document.contentMd, /后续行动/);
    });

    await check("生成分享并在普通 HTTP 下核对剪贴板", async () => {
      await click(clickable('button[title="分享与访问权限"]'));
      await cdp.waitFor(`Boolean(${namedButton("生成分享链接")})`);
      await cdp.evaluate(`(${namedButton("生成分享链接")}).form.requestSubmit()`);
      await click(namedButton("复制"));
      const shares = await api(`/documents/${created.id}/shares`, { token });
      const link = `${origin}/share/${shares[0].shareToken}`;
      if (!await cdp.evaluate("window.isSecureContext")) {
        await cdp.waitFor(`Boolean(${namedButton("已复制")})`);
        await cdp.evaluate(`(() => {
          const input = document.createElement('textarea');
          input.id = 'paste-check';
          document.querySelector('[role=dialog]').append(input);
          input.focus();
        })()`);
        const modifiers = process.platform === "darwin" ? 4 : 2;
        await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", modifiers,
          key: "v", code: "KeyV", windowsVirtualKeyCode: 86, commands: ["Paste"] });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", modifiers, key: "v", code: "KeyV", windowsVirtualKeyCode: 86 });
        const pasted = await cdp.waitFor('document.getElementById("paste-check").value', 4000, 50);
        assert.equal(pasted, link);
      }
      await click(clickable('button[aria-label="关闭分享设置"]'));
      const debuggerInfo = await (await fetch(`${debugUrl}/json/version`)).json();
      const browser = new CDPClient(debuggerInfo.webSocketDebuggerUrl);
      await browser.connect(false);
      const { browserContextId } = await browser.send('Target.createBrowserContext');
      try {
        const { targetId } = await browser.send('Target.createTarget', { url: link, browserContextId });
        const guest = new CDPClient(`ws://127.0.0.1:${debugPort}/devtools/page/${targetId}`);
        try {
          await guest.connect();
          await guest.waitFor('document.querySelector("article")?.innerText.includes("后续行动")');
          assert.equal(await guest.evaluate('localStorage.getItem("syncnote_access_token")'), null);

          const commentShare = await api(`/documents/${created.id}/shares`, {
            token, method: 'POST', expected: 201, body: { permission: 'COMMENT', allowExport: true },
          });
          await guest.send('Page.navigate', { url: `${origin}/share/${commentShare.shareToken}` });
          await guest.waitFor('Boolean(document.querySelector("input[aria-label=\\"访客昵称\\"]"))');
          await setInput('input[aria-label="访客昵称"]', '回归访客', guest);
          await setInput('textarea[aria-label="评论内容"]', '外链评论回归', guest);
          await click(namedButton('发表评论'), guest);
          await guest.waitFor('document.body.innerText.includes("外链评论回归")');
          await click(namedButton('回复'), guest);
          await setInput('textarea[aria-label="评论内容"]', '外链回复回归', guest);
          await click(namedButton('发表评论'), guest);
          await guest.waitFor('document.body.innerText.includes("外链回复回归")');
          await click(namedButton('标记已解决'), guest);
          await guest.waitFor(`Boolean(${namedButton('重开评论')})`);
          await click(namedButton('重开评论'), guest);
          await guest.waitFor(`Boolean(${namedButton('标记已解决')})`);

          const { data: printed } = await guest.send('Page.printToPDF', { preferCSSPageSize: true });
          const pdf = Buffer.from(printed, 'base64');
          assert.equal(pdf.subarray(0, 5).toString('ascii'), '%PDF-');
          if (process.env.E2E_PRINT_FILE) await writeFile(process.env.E2E_PRINT_FILE, pdf);
        } finally {
          guest.close();
        }
      } finally {
        await browser.send('Target.disposeBrowserContext', { browserContextId });
        browser.close();
      }
    });

    await check("窄屏打开侧栏且编辑画布不被挤压", async () => {
      await cdp.send("Page.bringToFront");
      await cdp.setViewport(390, 844, true);
      const sidebar = 'aside.noter-sidebar';
      await cdp.waitFor(`Boolean(${clickable(sidebar)})`);
      if (!await cdp.evaluate(`(${clickable(sidebar)}).getAttribute("aria-hidden") === "true"`)) {
        await click(clickable('button[aria-label="收起侧边栏"]'));
      }
      const before = await cdp.evaluate('document.querySelector("#main-content").clientWidth');
      await click(clickable('button[aria-label="展开侧边栏"]'));
      await cdp.waitFor(`(${clickable(sidebar)}).getAttribute("aria-hidden") === "false"`);
      assert.equal(await cdp.evaluate(`getComputedStyle(${clickable(sidebar)}).position`), "fixed");
      assert.equal(await cdp.evaluate('document.querySelector("#main-content").clientWidth'), before);
      const backdropPoint = await cdp.waitFor(`(() => {
        const x = innerWidth - 5;
        const y = innerHeight / 2;
        return document.elementFromPoint(x, y)?.matches('.sn-sidebar-backdrop') ? { x, y } : null;
      })()`);
      await cdp.mouseClick(backdropPoint.x, backdropPoint.y);
      await cdp.waitFor(`(${clickable(sidebar)}).getAttribute("aria-hidden") === "true"`);
    });

    if (process.env.E2E_REPORT) {
      await writeFile(process.env.E2E_REPORT, JSON.stringify({ origin, checks: results }, null, 2) + "\n");
    }
    console.log(`${results.length}/4 browser checks passed`);
  } finally {
    cdp?.close();
    if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
      const finished = new Promise((resolve) => chrome.once("close", resolve));
      chrome.kill();
      await Promise.race([finished, delay(2000)]);
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

await run();
