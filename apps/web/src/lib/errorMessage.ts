export interface HttpLikeError {
  status?: number;
  message?: string | string[];
  retryAfterSeconds?: number;
}

export function normalizeServerErrorMessage(rawMessage: unknown, fallback = '请求失败，请稍后重试'): string {
  if (Array.isArray(rawMessage)) {
    const joined = rawMessage
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean)
      .join('；');
    if (joined) return joined;
  } else if (typeof rawMessage === 'string' && rawMessage.trim()) {
    return rawMessage.trim();
  }
  return fallback;
}

/**
 * 将后端及网络错误规范化为清晰友好的中文提示，并针对 429 限流与重试等待秒数提供明确反馈。
 */
export function formatApiErrorMessage(err: unknown, fallback = '操作失败，请稍后重试'): string {
  const obj = (err && typeof err === 'object' ? err : {}) as HttpLikeError;
  const status = typeof obj.status === 'number' ? obj.status : undefined;
  const rawMessage = err instanceof Error ? err.message : obj.message;
  const normalized = normalizeServerErrorMessage(rawMessage, '');

  if (status === 429) {
    const retryHint =
      typeof obj.retryAfterSeconds === 'number' && obj.retryAfterSeconds > 0
        ? `（约 ${obj.retryAfterSeconds} 秒后可重试）`
        : '';
    if (normalized && /[\u4e00-\u9fa5]/.test(normalized)) {
      return normalized.includes('秒') ? normalized : `${normalized}${retryHint}`;
    }
    return `操作过于频繁，请稍后再试${retryHint}`;
  }

  if (status === 401) {
    return normalized && /[\u4e00-\u9fa5]/.test(normalized) ? normalized : '登录状态已失效，请重新登录';
  }

  if (status === 403) {
    return normalized && /[\u4e00-\u9fa5]/.test(normalized) ? normalized : '当前账号暂无此操作权限';
  }

  if (status === 404) {
    return normalized && /[\u4e00-\u9fa5]/.test(normalized) ? normalized : '目标内容不存在或无权访问';
  }

  if (status !== undefined && status >= 500) {
    return normalized && /[\u4e00-\u9fa5]/.test(normalized)
      ? normalized
      : `服务端暂不可用（HTTP ${status}），请稍后重试`;
  }

  if (normalized) {
    if (normalized === 'Failed to fetch' || normalized.includes('NetworkError')) {
      return '无法连接服务端，请检查网络或服务状态';
    }
    return normalized;
  }

  return fallback;
}
