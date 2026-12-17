import { Schema } from '@tiptap/pm/model';
import { describe, expect, it, vi } from 'vitest';
import { createDiscussionSession } from '../src/components/Editor/discussionSession';

const schema = new Schema({
  nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} },
});
const doc = schema.node('doc', {}, [schema.node('paragraph', {}, [schema.text('试航讨论选区')])]);
const quote = { doc, from: 1, to: 3, text: doc.textBetween(1, 3) };

describe('one volatile discussion session for both entrances', () => {
  it('has both subscribers read the same draft and cancels a quote without removing the text', () => {
    const session = createDiscussionSession();
    const inspector = vi.fn(() => session.getSnapshot());
    const footer = vi.fn(() => session.getSnapshot());
    session.subscribe(inspector);
    session.subscribe(footer);
    session.changeText('同一条草稿');
    session.changeQuote(quote);
    expect(inspector.mock.results.at(-1)?.value).toBe(footer.mock.results.at(-1)?.value);
    expect(session.getSnapshot().draft.quote).toBe(quote);
    session.changeQuote(null);
    expect(session.getSnapshot().draft).toMatchObject({ text: '同一条草稿', quote: null });
  });

  it('prevents overlapping writes and clears exactly the submitted revision, not subsequently edited text', () => {
    const session = createDiscussionSession();
    session.changeText('待提交');
    const original = session.begin({ kind: 'post' })!;
    expect(session.begin({ kind: 'post' })).toBeUndefined();
    expect(session.begin({ kind: 'resolve', id: 't' })).toBeUndefined();
    expect(original.draft.text).toBe('待提交');
    session.changeText('编辑过');
    session.changeText('待提交');
    session.settle(original, { ok: true });
    expect(session.getSnapshot().draft.text).toBe('待提交'); // equal bytes, different draft
    const queued = session.begin({ kind: 'post' })!;
    session.settle(original, { ok: false, message: '旧请求晚到' });
    expect(session.getSnapshot().pending).toEqual({ kind: 'post' });
    session.settle(queued, { ok: true });
    expect(session.getSnapshot()).toMatchObject({ pending: null, draft: { text: '' }, error: '' });
  });

  it('leaves text and its selected quotation intact on failure; allows a retry', () => {
    const session = createDiscussionSession();
    session.changeText('保留原稿');
    session.changeQuote(quote);
    const previous = session.begin({ kind: 'post' })!;
    session.settle(previous, { ok: false, message: '暂时离线' });
    expect(session.getSnapshot()).toMatchObject({
      pending: null,
      draft: { text: '保留原稿', quote },
      error: '暂时离线',
    });
    const retried = session.begin({ kind: 'post' })!;
    session.settle(retried, { ok: true });
    expect(session.getSnapshot().draft).toMatchObject({ text: '', quote: null });
  });

  it('keeps reply drafts per thread, and never copies drafts or completion to another document/account', () => {
    const old = createDiscussionSession();
    old.changeReply('thread-1', '原回复');
    old.changeReply('thread-2', '另一条回复');
    const sending = old.begin({ kind: 'reply', id: 'thread-1' })!;
    const next = createDiscussionSession();
    next.changeText('新文稿草稿');
    expect(next.getSnapshot().replies).toEqual({});
    old.changeReply('thread-1', '发出后继续补充');
    old.settle(sending, { ok: true });
    expect(old.getSnapshot().replies['thread-1'].text).toBe('发出后继续补充');
    expect(old.getSnapshot().replies['thread-2'].text).toBe('另一条回复');
    expect(next.getSnapshot().draft.text).toBe('新文稿草稿');
  });
});
