import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const q = JSON.stringify;
export const element = (selector) => `document.querySelector(${q(selector)})`;
export const control = (selector, name) =>
  `[...document.querySelectorAll(${q(selector)})].find(el => el.getClientRects().length && (el.getAttribute('aria-label') || el.innerText.trim()) === ${q(name)})`;

class CDP {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("DevTools WebSocket connection timed out")), 5000);
      this.ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      this.ws.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error("DevTools WebSocket connection failed"));
      }, { once: true });
    });
    this.ws.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data);
      const entry = this.pending.get(message.id);
      if (entry) {
        this.pending.delete(message.id);
        clearTimeout(entry.timer);
        if (message.error) entry.reject(new Error(`${entry.method} failed: ${message.error.message}`));
        else entry.resolve(message.result);
      } else {
        for (const fn of this.listeners.get(message.method) ?? []) fn(message.params);
      }
    });
    this.ws.addEventListener("close", () => {
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(`DevTools disconnected during ${entry.method}`));
      }
      this.pending.clear();
    });
  }

  send(method, params = {}) {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`DevTools not connected: ${method}`));
    }
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`DevTools command timed out: ${method}`));
      }, 8000);
      this.pending.set(id, { method, resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(event, fn) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), fn]);
  }

  async evaluate(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    // Don't include a payload/stack from the page: it can contain a test login or a share token.
    if (res.exceptionDetails) throw new Error("Browser evaluation raised an exception");
    return res.result?.value;
  }

  close() {
    this.ws?.close();
  }
}

class Page extends CDP {
  async waitFor(condition, label, timeoutMs = 12000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      // Page.navigate/reload can temporarily dispose of the previous JS world.
      const value = await this.evaluate(condition).catch((error) => {
        if (/context|navigat/i.test(error.message)) return null;
        throw error;
      });
      if (value) return value;
      await delay(90);
    }
    throw new Error(`Timed out: ${label}`);
  }

  async navigate(url) {
    const document = await this.evaluate("performance.timeOrigin");
    const { errorText } = await this.send("Page.navigate", { url });
    assert.ok(!errorText, "Browser navigation failed");
    await this.waitFor(`performance.timeOrigin !== ${q(document)} && document.readyState !== 'loading'`,
      "new application document");
  }

  async reload() {
    const document = await this.evaluate("performance.timeOrigin");
    await this.send("Page.reload", { ignoreCache: true });
    await this.waitFor(`performance.timeOrigin !== ${q(document)} && document.readyState !== 'loading'`,
      "new document after browser reload");
  }

  async viewport(width, height, mobile = false) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width, height, mobile, deviceScaleFactor: 1,
    });
    await this.waitFor(`innerWidth === ${width}`, "viewport width");
  }

  async mouseClick(x, y) {
    const params = { x, y, button: "left", clickCount: 1 };
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", ...params });
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...params });
  }

  async click(target, label) {
    await this.waitFor(`Boolean(${target})`, label);
    const hitTest = `(() => {
      const node = ${target};
      if (!node || node.disabled || node.getAttribute('aria-disabled') === 'true') return null;
      node.scrollIntoView({block: 'center', inline: 'nearest'});
      const {left, right, top, bottom} = node.getBoundingClientRect();
      const minX = Math.max(0, left), maxX = Math.min(innerWidth, right);
      const minY = Math.max(0, top), maxY = Math.min(innerHeight, bottom);
      if (minX >= maxX || minY >= maxY) return null;
      for (const f of [.5, .3, .7]) {
        const point = {x: minX + (maxX - minX) / 2, y: minY + (maxY - minY) * f};
        if (node.contains(document.elementFromPoint(point.x, point.y))) return point;
      }
      return null;
    })()`;
    let point;
    try {
      point = await this.waitFor(hitTest, `${label} is clickable`, 8000);
    } catch (error) {
      // Layout metadata only. Never dump full DOM, contents, or URLs from a failure.
      const layout = await this.evaluate(`(() => {
        const node = ${target};
        if (!node) return '';
        const {x, y, width, height} = node.getBoundingClientRect();
        const hit = document.elementFromPoint(x + width / 2, y + height / 2);
        return [node.tagName, Math.round(x), Math.round(y), Math.round(width), Math.round(height),
          innerWidth, innerHeight, hit?.tagName, hit?.classList?.[0]].join(' ');
      })()`).catch(() => '');
      throw new Error(layout ? `${error.message} (layout: ${layout})` : error.message);
    }
    await this.mouseClick(point.x, point.y);
  }

  async fill(target, value, label) {
    await this.waitFor(`Boolean(${target})`, label);
    await this.evaluate(`(() => {
      const field = ${target};
      field.focus();
      field.select();
    })()`);
    await this.send("Input.insertText", { text: value });
    assert.ok(await this.evaluate(`(${target})?.value === ${q(value)}`), `Could not fill ${label}`);
  }

  async key(key, code, windowsVirtualKeyCode, modifiers = 0, commands) {
    const event = { key, code, windowsVirtualKeyCode, modifiers };
    await this.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...event, ...(commands && { commands }) });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
  }

  async readClipboard(scope = "body") {
    const readText = "navigator.clipboard?.readText().catch(() => '') || ''";
    const fromApi = await this.evaluate(readText).catch(() => "");
    if (fromApi) return fromApi;
    await this.evaluate(`(() => {
      const field = document.createElement('textarea');
      field.id = 'noter-e2e-paste-probe';
      field.setAttribute('aria-label', '合成测试剪贴板');
      (${element(scope)}).append(field);
      field.focus();
    })()`);
    try {
      await this.key("v", "KeyV", 86, process.platform === "darwin" ? 4 : 2, ["Paste"]);
      return await this.waitFor("document.getElementById('noter-e2e-paste-probe')?.value", "clipboard paste", 4000);
    } finally {
      await this.evaluate("document.getElementById('noter-e2e-paste-probe')?.remove()");
    }
  }
}

function chromeExecutable() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = {
    darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium"],
    win32: [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA]
      .filter(Boolean).map((directory) => path.join(directory, "Google", "Chrome", "Application", "chrome.exe")),
    linux: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"],
  };
  const executable = (candidates[process.platform] || []).find(existsSync);
  if (!executable) throw new Error("Chrome or Chromium not found; set CHROME_PATH to a runnable browser");
  return executable;
}

export async function startBrowser() {
  const profile = await mkdtemp(path.join(tmpdir(), "noter-chrome-"));
  let chrome;
  let browser;
  let stderr = "";
  let capture = true;
  const pages = new Set();
  const close = async () => {
    for (const page of pages) page.close();
    browser?.close();
    if (chrome?.pid && chrome.exitCode === null && chrome.signalCode === null) {
      const finished = new Promise((resolve) => chrome.once("close", resolve));
      chrome.kill();
      await Promise.race([finished, delay(2000)]);
      if (chrome.exitCode === null && chrome.signalCode === null) chrome.kill("SIGKILL");
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  };
  try {
    // Test stacks often export database and token secrets. They are not browser inputs.
    const browserEnvironment = /^(PATH|HOME|USER|LOGNAME|SHELL|TMP|TEMP|TMPDIR|LANG|LANGUAGE|LC_.+|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|APPDATA|LOCALAPPDATA|PROGRAMFILES(\(X86\))?|USERPROFILE|LD_LIBRARY_PATH|DYLD_LIBRARY_PATH|XDG_(RUNTIME_DIR|DATA_DIRS|CONFIG_DIRS|CURRENT_DESKTOP|SESSION_TYPE)|DISPLAY|WAYLAND_DISPLAY|DBUS_SESSION_BUS_ADDRESS|FONTCONFIG_(FILE|PATH))$/i;
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => browserEnvironment.test(key)));
    if (process.platform === "linux") {
      // Chromium's font cache must also be writable when HOME is read-only.
      env.XDG_CACHE_HOME = path.join(profile, "cache");
      env.XDG_CONFIG_HOME = path.join(profile, "config");
      await mkdir(env.XDG_CACHE_HOME);
      await mkdir(env.XDG_CONFIG_HOME);
    }
    chrome = spawn(chromeExecutable(), [
      "--headless", "--no-first-run", "--no-default-browser-check", "--no-proxy-server",
      "--disable-background-networking", "--remote-debugging-address=127.0.0.1",
      "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
    ], { env, stdio: ["ignore", "ignore", "pipe"] });
    // Capture startup only, before creating any application targets or fixtures.
    chrome.stderr.setEncoding("utf8").on("data", (chunk) => {
      if (capture) stderr = (stderr + chunk).slice(-3000);
    });
    let launchError;
    chrome.once("error", (error) => { launchError = error; });

    let port;
    const deadline = Date.now() + 12000;
    while (!port && Date.now() < deadline) {
      if (launchError) throw new Error(`Could not spawn Chrome (${launchError.code || "unknown error"})`);
      if (chrome.exitCode !== null || chrome.signalCode !== null) {
        throw new Error(`Chrome exited before browser checks (code ${chrome.exitCode ?? "-"}, signal ${chrome.signalCode ?? "-"})`);
      }
      const active = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8").catch(() => "")).split("\n")[0].trim();
      if (/^\d+$/.test(active)) port = Number(active);
      else await delay(100);
    }
    assert.ok(port > 0 && port <= 65535, "Chrome did not open a local DevTools endpoint");
    const version = await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(5000), redirect: "error",
    });
    assert.ok(version.ok, "Chrome version endpoint is unavailable");
    const info = await version.json();
    browser = new CDP(info.webSocketDebuggerUrl);
    await browser.connect();
    capture = false;
    return {
      version: info.Browser,
      async newPage({ clipboardOrigin } = {}) {
        const { browserContextId } = await browser.send("Target.createBrowserContext", { disposeOnDetach: true });
        if (clipboardOrigin) {
          // Only the disposable browser context at the local test origin, never a user's profile.
          await browser.send("Browser.grantPermissions", {
            browserContextId, origin: clipboardOrigin,
            permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
          }).catch(() => {}); // The Paste fallback works on builds without this protocol command.
        }
        const { targetId } = await browser.send("Target.createTarget", { url: "about:blank", browserContextId });
        const page = new Page(`ws://127.0.0.1:${port}/devtools/page/${targetId}`);
        pages.add(page);
        await page.connect();
        await page.send("Page.enable");
        await page.send("Runtime.enable");
        await page.viewport(1280, 800);
        return page;
      },
      close,
    };
  } catch (error) {
    await close().catch(() => {});
    error.startupDiagnostic = stderr
      .replaceAll(profile, "<temporary profile>")
      .replace(/\b(?:https?|wss?):\/\/[^\s]+/gi, "<URL>")
      .replace(/\b(?:password|token|secret|authorization|cookie)\s*[:=][^\r\n]*/gi, "<redacted>")
      .trim().slice(-1800);
    throw error;
  }
}
