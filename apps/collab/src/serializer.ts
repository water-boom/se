import * as Y from 'yjs';

/** Reconstruct legacy documents that predate persisted Yjs state. */
export function proseMirrorAstToYDoc(ast: any): Y.Doc {
  if (!ast || ast.type !== 'doc' || !Array.isArray(ast.content)) {
    throw new Error('Invalid stored document AST');
  }
  const ydoc = new Y.Doc();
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
      for (const [key, value] of Object.entries(child.attrs || {})) {
        element.setAttribute(key, value as any);
      }
      parent.insert(parent.length, [element]);
      if (child.content !== undefined && !Array.isArray(child.content)) throw new Error('Invalid AST content');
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
      const attrs = item.getAttributes();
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
              ...(typeof markAttrs === 'object' && markAttrs !== null && Object.keys(markAttrs).length > 0 ? { attrs: markAttrs } : {}),
            }));
          }
          nodes.push(textNode);
        }
      }
    }
  }
  return nodes;
}

export function astToMarkdown(node: any): string {
  if (!node) return '';
  if (node.type === 'doc') {
    return (node.content || []).map(astToMarkdown).join('\n\n');
  }
  if (node.type === 'paragraph') {
    return (node.content || []).map(astToMarkdown).join('');
  }
  if (node.type === 'heading') {
    const level = node.attrs?.level || 1;
    const prefix = '#'.repeat(level) + ' ';
    const text = (node.content || []).map(astToMarkdown).join('');
    return prefix + text;
  }
  if (node.type === 'text') {
    let t = node.text || '';
    if (node.marks) {
      for (const mark of node.marks) {
        if (mark.type === 'bold') t = `**${t}**`;
        if (mark.type === 'italic') t = `*${t}*`;
        if (mark.type === 'code') t = `\`${t}\``;
      }
    }
    return t;
  }
  if (node.type === 'bulletList') {
    return (node.content || []).map((li: any) => `- ${astToMarkdown(li)}`).join('\n');
  }
  if (node.type === 'orderedList') {
    return (node.content || []).map((li: any, idx: number) => `${idx + 1}. ${astToMarkdown(li)}`).join('\n');
  }
  if (node.type === 'listItem') {
    return (node.content || []).map(astToMarkdown).join('\n');
  }
  if (node.type === 'codeBlock') {
    const lang = node.attrs?.language || '';
    const text = (node.content || []).map(astToMarkdown).join('');
    return `\`\`\`${lang}\n${text}\n\`\`\``;
  }
  if (node.type === 'blockquote') {
    const text = (node.content || []).map(astToMarkdown).join('\n');
    return `> ${text}`;
  }
  if (node.type === 'callout') {
    const type = (node.attrs?.type || 'info').toUpperCase();
    const icon = node.attrs?.icon ? ` ${node.attrs.icon}` : '';
    const body = (node.content || []).map(astToMarkdown).join('\n');
    const lines = body ? body.split('\n') : [''];
    return `> [!${type}]${icon}\n` + lines.map((l: string) => `> ${l}`).join('\n');
  }
  if (node.type === 'image') {
    const src = node.attrs?.src || '';
    const alt = node.attrs?.alt || '';
    const title = node.attrs?.title ? ` "${node.attrs.title}"` : '';
    return `![${alt}](${src}${title})`;
  }
  if (node.content) {
    return node.content.map(astToMarkdown).join('');
  }
  return '';
}

export function yDocToProseMirrorAstAndMd(ydoc: Y.Doc): { ast: any; md: string } {
  // Updates received over the wire initially create an untyped shared value.
  // Resolve its concrete type before inspecting it.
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

  // Fallback: check shared types (like 'content' or 'default' if it was a Y.Text)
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
