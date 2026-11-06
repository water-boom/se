import * as Y from 'yjs';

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
              ...(typeof markAttrs === 'object' && markAttrs !== null ? { attrs: markAttrs } : {}),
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
        if (mark.type === 'strike' || mark.type === 'strikethrough') t = `~~${t}~~`;
        if (mark.type === 'code') t = `\`${t}\``;
        if (mark.type === 'link') {
          const href = mark.attrs?.href || '';
          t = `[${t}](${href})`;
        }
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
  if (node.type === 'taskList') {
    return (node.content || []).map(astToMarkdown).join('\n');
  }
  if (node.type === 'taskItem') {
    const check = node.attrs?.checked ? '- [x] ' : '- [ ] ';
    const content = (node.content || []).map(astToMarkdown).join('\n');
    return `${check}${content}`;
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
  if (node.type === 'horizontalRule') {
    return '---';
  }
  if (node.type === 'hardBreak') {
    return '\n';
  }
  if (node.type === 'image') {
    const src = node.attrs?.src || '';
    const alt = node.attrs?.alt || '';
    const title = node.attrs?.title ? ` "${node.attrs.title}"` : '';
    return `![${alt}](${src}${title})`;
  }
  if (node.type === 'table') {
    const rows = node.content || [];
    if (rows.length === 0) return '';
    const renderedRows: string[] = [];
    rows.forEach((row: any, rowIndex: number) => {
      const cells = (row.content || []).map((cell: any) => {
        return (cell.content || [])
          .map(astToMarkdown)
          .join(' ')
          .replace(/\n+/g, ' ')
          .replace(/\|/g, '\\|')
          .trim();
      });
      renderedRows.push(`| ${cells.join(' | ')} |`);
      if (rowIndex === 0) {
        const delimiter = cells.map(() => '---').join(' | ');
        renderedRows.push(`| ${delimiter} |`);
      }
    });
    return renderedRows.join('\n');
  }
  if (node.type === 'tableRow') {
    const cells = (node.content || []).map((c: any) => astToMarkdown(c).trim()).join(' | ');
    return `| ${cells} |`;
  }
  if (node.type === 'tableCell' || node.type === 'tableHeader') {
    return (node.content || []).map(astToMarkdown).join(' ').replace(/\n+/g, ' ');
  }
  if (node.content) {
    return node.content.map(astToMarkdown).join('');
  }
  return '';
}

export function yDocToProseMirrorAstAndMd(ydoc: Y.Doc): { ast: any; md: string } {
  const defaultShare = ydoc.share.get('default');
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
