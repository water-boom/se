import { formatApiErrorMessage } from '../lib/errorMessage';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export function parseRetryAfterHeader(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const parsedMs = Date.parse(trimmed);
  if (!Number.isNaN(parsedMs)) {
    return Math.max(1, Math.ceil((parsedMs - Date.now()) / 1000));
  }
  return undefined;
}

export async function readApiResponse<T>(response: Response, assumeJson = false): Promise<T> {
  if (!response.ok) {
    let rawMessage: unknown = undefined;
    try {
      const errJson = await response.json();
      rawMessage = errJson?.message ?? errJson?.error;
    } catch {
      // non-JSON or empty error response body
    }
    const retryAfterSeconds = parseRetryAfterHeader(response.headers?.get?.('retry-after'));
    const errMessage = formatApiErrorMessage(
      { status: response.status, message: rawMessage, retryAfterSeconds },
      assumeJson ? `请求失败（${response.status}）` : `HTTP error ${response.status}`,
    );
    throw new ApiRequestError(errMessage, response.status, retryAfterSeconds);
  }

  const contentType = response.headers?.get('content-type');
  if (assumeJson || contentType?.includes('application/json')) {
    const json = await response.json();
    // Handle standard envelope { code, message, data }
    if (json && typeof json === 'object' && 'data' in json && (assumeJson || 'code' in json)) {
      return json.data as T;
    }
    return json as T;
  }

  return (await response.text()) as unknown as T;
}
