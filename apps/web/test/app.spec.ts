import { describe, it, expect } from 'vitest';
import { UserRole } from '@syncnote/shared';

describe('App', () => {
  it('loads UserRole from @syncnote/shared', () => {
    expect(UserRole.OWNER).toBe('OWNER');
  });
});
