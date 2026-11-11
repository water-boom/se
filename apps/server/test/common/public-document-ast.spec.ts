import { publicDocumentAst } from '../../src/common/public-document-ast';

describe('Public document AST', () => {
  it('removes internal collaborative history without mutating the stored document', () => {
    const stored = { type: 'doc', content: [{ type: 'paragraph' }], _syncnoteYjsState: 'internal-state' };
    expect(publicDocumentAst(stored)).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
    expect(stored._syncnoteYjsState).toBe('internal-state');
  });
});
