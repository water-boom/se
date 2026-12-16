import { describe, expect, it } from 'vitest';
import { documentOpenIssueForStatus, documentOpenIssueForCollaboration } from '../src/components/Editor/documentEntryState';

describe('document entry status', () => {
  it('differentiates session expiry, confirmed access loss, and temporary loading failures', () => {
    expect(documentOpenIssueForStatus(401)).toBe('session');
    expect([403, 404, 410].map(documentOpenIssueForStatus)).toEqual(['unavailable', 'unavailable', 'unavailable']);
    expect([undefined, 429, 500, 503].map(documentOpenIssueForStatus)).toEqual(['retryable', 'retryable', 'retryable', 'retryable']);
  });

  it('does not message session revocation as an ordinary collaboration failure', () => {
    expect(documentOpenIssueForCollaboration('Session revoked or expired')).toBe('session');
    expect(documentOpenIssueForCollaboration('Forbidden: Invalid or expired access token')).toBe('session');
    expect(documentOpenIssueForCollaboration('Document access revoked')).toBe('unavailable');
  });
});
