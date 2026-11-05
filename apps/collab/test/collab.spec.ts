import { describe, it, expect } from 'vitest';
import { server } from '../src/index.js';
import { DocPermission } from '@syncnote/shared';

describe('Collab Server initialization', () => {
  it('should be configured with default settings', () => {
    expect(server).toBeDefined();
    expect(DocPermission.READ).toBe('READ');
  });
});
