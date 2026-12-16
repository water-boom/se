import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DocPermission, UserRole } from '@syncnote/shared';
import { trashActions } from '../src/components/Modals/TrashModal';
import { shareIsExpired, ShareModal } from '../src/components/Modals/ShareModal';
import { ShareDiscussion } from '../src/components/PublicShare/ShareDiscussion';

describe('Scoped reading and sharing controls', () => {
  it('keeps the discussion draft, reply and subsequent reload scoped to one chapter of one link', () => {
    const thread = (token: string, docId: string) => ShareDiscussion({
      token, docId, guestName: '', onGuestNameChange: () => {}, switching: false,
    });
    expect(thread('one', 'A').key).not.toEqual(thread('one', 'B').key);
    expect(thread('one', 'A').key).not.toEqual(thread('two', 'A').key);
    expect(thread('one', 'A').key).toEqual(thread('one', 'A').key);
    const loading = renderToStaticMarkup(thread('one', 'A'));
    expect(loading).toContain('正在读取讨论');
    expect(loading).not.toContain('还没有讨论');
    expect(loading).toContain('aria-label="分享讨论"');
    expect(loading).toContain('访客昵称（可选）');
    expect(loading).toContain('评论内容');
  });

  it('unmounts the entire share form on close, using a different form per document', () => {
    const form = (docId: string, isOpen: boolean) => ShareModal({ docId, isOpen, docTitle: '共享页', onClose: () => {} });
    expect(form('A', false)).toBeNull();
    expect(form('A', true)).toHaveProperty('key', 'A');
    expect(form('B', true)).toHaveProperty('key', 'B');
  });

  it('expired and malformed validity dates do not offer active link actions', () => {
    const time = Date.UTC(2026, 11, 1);
    expect(shareIsExpired(null, time)).toBe(false);
    expect(shareIsExpired('not-a-date', time)).toBe(true);
    expect(shareIsExpired(new Date(time).toISOString(), time)).toBe(true);
    expect(shareIsExpired(new Date(time + 1).toISOString(), time)).toBe(false);
  });

  it('keeps workspace clearing separate from per-document restoration and purging', () => {
    expect(trashActions(UserRole.VIEWER, DocPermission.READ)).toEqual({ empty: false, restore: false, purge: false });
    expect(trashActions(UserRole.EDITOR, DocPermission.READ).restore).toBe(false);
    expect(trashActions(UserRole.EDITOR, DocPermission.EDIT)).toEqual({ empty: false, restore: true, purge: false });
    expect(trashActions(UserRole.ADMIN, DocPermission.EDIT)).toEqual({ empty: true, restore: true, purge: false });
    expect(trashActions(UserRole.OWNER, DocPermission.OWNER)).toEqual({ empty: true, restore: true, purge: true });
    expect(trashActions(undefined, DocPermission.EDIT).restore).toBe(false);
  });
});
