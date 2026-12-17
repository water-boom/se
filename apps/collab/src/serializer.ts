import * as Y from 'yjs';

import { astToMarkdown, sanitizeImageAttrsForPersistence } from '@syncnote/shared';

export { astToMarkdown, sanitizeImageAttrsForPersistence };

/** Reconstruct legacy documents that predate persisted Yjs state. */
export function proseMirrorAstToYDoc(ast: any, options?: { clientId?: number }): Y.Doc {
  if (!ast || ast.type !== 'doc' || !Array.isArray(ast.content)) {
    throw new Error('Invalid stored document AST');
  }
  const ydoc = new Y.Doc();
  if (options?.clientId !== undefined) {
    ydoc.clientID = options.clientId;
  }
  const fragment = ydoc.getXmlFragment('default');

  const appendChildren = (parent: Y.XmlFragment | Y.XmlElement, children: any[]) => {
    let text: Y.XmlText | null = null;
    for (const child of children) {
      if (!child || typeof child.type !== 'string') throw new Error('Invalid AST node');
      if (child.type === 'text') {
        if (typeof child.text !== 'string') throw new Error('Invalid AST text');
        if (!text) {
          text = new Y.XmlText();
          parent.insert(parent.length, [text]);
        }
        const marks: Record<string, any> = {};
        for (const mark of child.marks || []) {
          if (!mark || typeof mark.type !== 'string') throw new Error('Invalid AST mark');
          marks[mark.type] = mark.attrs || {};
        }
        text.insert(text.length, child.text, marks);
        continue;
      }
      text = null;
      const element = new Y.XmlElement(child.type);
      const attrs =
        child.type === 'image' ? sanitizeImageAttrsForPersistence(child.attrs) : child.attrs;
      for (const [key, value] of Object.entries(attrs || {})) {
        if (value !== undefined) {
          element.setAttribute(key, value as any);
        }
      }
      parent.insert(parent.length, [element]);
      if (child.content !== undefined && !Array.isArray(child.content)) {
        throw new Error('Invalid AST content');
      }
      appendChildren(element, child.content || []);
    }
  };
  appendChildren(fragment, ast.content);
  return ydoc;
}

export function xmlFragmentToNodes(fragment: Y.XmlFragment | Y.XmlElement): any[] {
  const nodes: any[] = [];
  const length = fragment.length;
  for (let i = 0; i < length; i++) {
    const item = fragment.get(i);
    if (item instanceof Y.XmlElement) {
      const type = item.nodeName;
      const rawAttrs = item.getAttributes();
      const attrs =
        type === 'image' ? sanitizeImageAttrsForPersistence(rawAttrs) || {} : rawAttrs;
      const childNodes = xmlFragmentToNodes(item);
      const node: any = { type };
      if (Object.keys(attrs).length > 0) {
        node.attrs = attrs;
      }
      if (childNodes.length > 0) {
        node.content = childNodes;
      }
      nodes.push(node);
    } else if (item instanceof Y.XmlText) {
      const deltas = item.toDelta();
      for (const delta of deltas) {
        if (typeof delta.insert === 'string' && delta.insert.length > 0) {
          const textNode: any = {
            type: 'text',
            text: delta.insert,
          };
          if (delta.attributes && Object.keys(delta.attributes).length > 0) {
            textNode.marks = Object.entries(delta.attributes).map(([markType, markAttrs]) => ({
              type: markType,
              ...(typeof markAttrs === 'object' &&
              markAttrs !== null &&
              Object.keys(markAttrs).length > 0
                ? { attrs: markAttrs }
                : {}),
            }));
          }
          nodes.push(textNode);
        }
      }
    }
  }
  return nodes;
}

export function yDocToProseMirrorAstAndMd(ydoc: Y.Doc): { ast: any; md: string } {
  const defaultShare = ydoc.share.has('default') ? ydoc.getXmlFragment('default') : undefined;
  if (defaultShare instanceof Y.XmlFragment && defaultShare.length > 0) {
    const content = xmlFragmentToNodes(defaultShare);
    const ast = {
      type: 'doc',
      content: content.length > 0 ? content : [{ type: 'paragraph' }],
    };
    const md = astToMarkdown(ast);
    return { ast, md };
  }

  for (const [, val] of ydoc.share.entries()) {
    if (val instanceof Y.Text && val.toString().length > 0) {
      const text = val.toString();
      const lines = text.split('\n');
      const content = lines.map((line) => ({
        type: 'paragraph',
        content: line ? [{ type: 'text', text: line }] : [],
      }));
      const ast = {
        type: 'doc',
        content: content.length > 0 ? content : [{ type: 'paragraph' }],
      };
      return { ast, md: text };
    }
    if (val instanceof Y.XmlFragment && val.length > 0) {
      const content = xmlFragmentToNodes(val);
      const ast = {
        type: 'doc',
        content: content.length > 0 ? content : [{ type: 'paragraph' }],
      };
      const md = astToMarkdown(ast);
      return { ast, md };
    }
  }

  return {
    ast: { type: 'doc', content: [{ type: 'paragraph' }] },
    md: '',
  };
}
