import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { classifyDraft } from '../src/components/Editor/collabDraft';

const room = (paragraphs = ['账号开通须复核权限']) => {
  const doc = new Y.Doc();
  const body = doc.getXmlFragment('default');
  body.insert(0, paragraphs.map((paragraph) => {
    const block = new Y.XmlElement('paragraph');
    const text = new Y.XmlText();
    text.insert(0, paragraph);
    block.insert(0, [text]);
    return block;
  }));
  return doc;
};

const copy = (source: Y.Doc) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(source));
  return doc;
};

describe('isolated collaboration draft compatibility', () => {
  it('does not resend an acknowledged copy of server state', () => {
    const server = room();
    const draft = copy(server);
    expect(classifyDraft(server, draft)).toBe('covered');
  });

  it('does not attach an independently hydrated tree even if it matches the server text exactly', () => {
    const current = room();
    const stale = room();
    expect(stale.getXmlFragment('default').toString()).toEqual(current.getXmlFragment('default').toString());
    expect(classifyDraft(current, stale)).toBe('separate');
    expect(classifyDraft(current, stale, Y.encodeStateVector(stale))).toBe('separate');
    expect(current.getXmlFragment('default').length).toBe(1);
    expect(stale.getXmlFragment('default').length).toBe(1);
  });

  it('keeps same-lineage text edits and insertions, then recognizes their server acknowledgment', () => {
    const server = room();
    const draft = copy(server);
    const body = draft.getXmlFragment('default');
    const canonical = body.get(0) as Y.XmlElement;
    const canonicalText = canonical.get(0) as Y.XmlText;
    canonicalText.insert(0, '测试组：');
    const addition = new Y.XmlElement('paragraph');
    const newText = new Y.XmlText();
    newText.insert(0, '这是一个尚未保存的真实修改');
    addition.insert(0, [newText]);
    body.insert(1, [addition]);
    expect(classifyDraft(server, draft)).toBe('compatible');
    expect(classifyDraft(server, draft, Y.encodeStateVector(server))).toBe('compatible');
    Y.applyUpdate(server, Y.encodeStateAsUpdate(draft));
    expect(server.getXmlFragment('default').length).toBe(2);
    expect(server.getXmlFragment('default').toString()).toContain('这是一个尚未保存的真实修改');
    expect(classifyDraft(server, draft)).toBe('covered');
  });

  it('recognizes pending deletes even when source clocks match', () => {
    const server = room(['原说明', '待删除']);
    const draft = copy(server);
    draft.getXmlFragment('default').delete(1, 1);
    expect(classifyDraft(server, draft)).toBe('compatible');
    Y.applyUpdate(server, Y.encodeStateAsUpdate(draft));
    expect(server.getXmlFragment('default').length).toBe(1);
    expect(classifyDraft(server, draft)).toBe('covered');
  });

  it('quarantines an unproven extra root even when the same cache also contains authentic state', () => {
    const server = room();
    const draft = copy(server);
    Y.applyUpdate(draft, Y.encodeStateAsUpdate(room()));
    expect(draft.getXmlFragment('default').length).toBe(2);
    expect(classifyDraft(server, draft)).toBe('separate');
    expect(server.getXmlFragment('default').length).toBe(1);
  });

  it('keeps structurally attached edits compatible even when a stale anchor references an old client', () => {
    const server = room();
    const draft = copy(server);
    const body = draft.getXmlFragment('default');
    const first = body.get(0) as Y.XmlElement;
    (first.get(0) as Y.XmlText).insert(0, '离线补充：');

    const staleAnchorDoc = new Y.Doc();
    staleAnchorDoc.getText('legacy').insert(0, 'old-seed');
    const staleAnchor = Y.encodeStateVector(staleAnchorDoc);

    expect(classifyDraft(server, draft, staleAnchor)).toBe('compatible');
  });
});
