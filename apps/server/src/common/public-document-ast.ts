/** Strip internal CRDT history before returning document JSON to API clients. */
export function publicDocumentAst(value: unknown): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const ast = { ...value } as Record<string, any>;
  delete ast._syncnoteYjsState;
  delete ast._syncnoteResetId;
  return ast;
}
