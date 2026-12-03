const DEFAULT_DEV_API_ORIGIN = 'http://localhost:3000';
const DEFAULT_DEV_WS_ORIGIN = 'ws://localhost:1234';

type BrowserWindowLike = {
  location?: {
    protocol?: string;
    host?: string;
    hostname?: string;
  };
};

function readWindow(override?: BrowserWindowLike | null): BrowserWindowLike | undefined {
  if (override !== undefined) return override || undefined;
  return typeof window !== 'undefined' ? window : undefined;
}

/**
 * 解析 REST API 基础地址。
 * 在浏览器运行且未显式覆盖 VITE_API_URL 时优先走同源相对路径 `/api/v1`，
 * 以便直接兼容 Vite 开发代理、局域网多机访问与 Nginx/Caddy 单入口反代。
 */
export function resolveApiBaseUrl(
  envUrl?: string,
  winOverride?: BrowserWindowLike | null,
): string {
  const configured =
    envUrl !== undefined
      ? envUrl.trim()
      : typeof import.meta !== 'undefined'
        ? String((import.meta as any).env?.VITE_API_URL || '').trim()
        : '';

  if (configured) {
    return configured.length > 1 ? configured.replace(/\/+$/, '') : configured;
  }

  const win = readWindow(winOverride);
  if (win?.location) {
    return '/api/v1';
  }

  return `${DEFAULT_DEV_API_ORIGIN}/api/v1`;
}

/**
 * 解析协同 WebSocket 连接地址。
 * 在浏览器运行且未显式指定独立 WS 域名时默认复用当前页面的 host 与协议（`/collab`），
 * 确保仅开放单端口（5173/80/443）的内网和 HTTPS 环境均可无缝升级 WSS。
 */
export function resolveCollabWsUrl(
  envUrl?: string,
  winOverride?: BrowserWindowLike | null,
): string {
  const configured =
    envUrl !== undefined
      ? envUrl.trim()
      : typeof import.meta !== 'undefined'
        ? String((import.meta as any).env?.VITE_COLLAB_WS_URL || '').trim()
        : '';

  const win = readWindow(winOverride);
  const wsProtocol = win?.location?.protocol === 'https:' ? 'wss:' : 'ws:';

  if (configured) {
    if (/^wss?:\/\//i.test(configured)) {
      return configured;
    }
    if (/^https?:\/\//i.test(configured)) {
      return configured.replace(/^http/i, 'ws');
    }
    if (configured.startsWith('/')) {
      return win?.location?.host
        ? `${wsProtocol}//${win.location.host}${configured}`
        : `${DEFAULT_DEV_WS_ORIGIN}${configured}`;
    }
    return configured;
  }

  if (win?.location?.host) {
    return `${wsProtocol}//${win.location.host}/collab`;
  }

  return DEFAULT_DEV_WS_ORIGIN;
}

/**
 * 将服务端返回的同源相对资产地址（如 `/api/v1/attachments/:id/content?ticket=...`）
 * 与绝对预签名 S3 地址统一解析为浏览器可直接 fetch / `<img src>` 访问的地址。
 */
export function resolveApiAssetUrl(targetUrl: string, apiBaseUrl: string): string {
  if (!targetUrl) return '';
  if (/^https?:\/\//i.test(targetUrl) || targetUrl.startsWith('data:') || targetUrl.startsWith('blob:')) {
    return targetUrl;
  }
  if (targetUrl.startsWith('/') && /^https?:\/\//i.test(apiBaseUrl)) {
    try {
      const origin = new URL(apiBaseUrl).origin;
      return `${origin}${targetUrl}`;
    } catch {
      return targetUrl;
    }
  }
  return targetUrl;
}
