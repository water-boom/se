export type DocumentOpenIssue = 'unavailable' | 'session' | 'retryable';

export function documentOpenIssueForStatus(status?: number): DocumentOpenIssue {
  if (status === 401) return 'session';
  if (status === 403 || status === 404 || status === 410) return 'unavailable';
  return 'retryable';
}

export function documentOpenIssueForCollaboration(reason: string): 'session' | 'unavailable' {
  if (/expired|revoked session|session.*revoked|invalid.*token|missing access token/i.test(reason)) return 'session';
  return 'unavailable';
}
