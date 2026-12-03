import * as Y from 'yjs';

function isExpiringPresignedUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  return (
    rawUrl.includes('X-Amz-Signature=') ||
    rawUrl.includes('X-Amz-Credential=') ||
    rawUrl.includes('X-Amz-Expires=') ||
    rawUrl.includes('downloadSignature=') ||
    rawUrl.includes('uploadSignature=')
  );
}

/** 剥离带有效期的对象存储预签名参数，仅保留稳定 attachmentId/静态路径。 */
export function sanitizeImageAttrsForPersistence(
  attrs: Record<string, any> | undefined,
): Record<string, any> | undefined {
  if (!attrs) return attrs;
  if (attrs.attachmentId && typeof attrs.src === 'string' && isExpiringPresignedUrl(attrs.src)) {
    const cleaned = { ...attrs };
    delete cleaned.src;
    return cleaned;
  }
  return attrs;
}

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

function serializeTable(node: any): string {
  const rows: any[] = node.content || [];
  if (rows.length === 0) return '';
  const matrix = rows.map((row) =>
    (row.content || []).map((cell: any) =>
      ((cell.content || [])
        .map(astToMarkdown)
        .join(' ')
        .replace(/\s*\n\s*/g, ' ')
        .replace(/\|/g, '\\|')).trim(),
    ),
  );
  const colCount = Math.max(...matrix.map((r) => r.length), 1);
  const padRow = (r: string[]) => {
    const padded = [...r];
    while (padded.length < colCount) padded.push('');
    return `| ${padded.join(' | ')} |`;
  };
  const header = padRow(matrix[0]);
  const separator = `| ${Array(colCount).fill('---').join(' | ')} |`;
  const body = matrix.slice(1).map(padRow);
  return [header, separator, ...body].join('\n');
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
    const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 1));
    const prefix = '#'.repeat(level) + ' ';
    const text = (node.content || []).map(astToMarkdown).join('');
    return prefix + text;
  }
  if (node.type === 'horizontalRule') {
    return '---';
  }
  if (node.type === 'text') {
    let t = node.text || '';
    if (node.marks) {
      for (const mark of node.marks) {
        if (mark.type === 'bold') t = `**${t}**`;
        if (mark.type === 'italic') t = `*${t}*`;
        if (mark.type === 'strike') t = `~~${t}~~`;
        if (mark.type === 'highlight') t = `==${t}==`;
        if (mark.type === 'code') t = `\`${t}\``;
        if (mark.type === 'link' && mark.attrs?.href) {
          const safeHref = String(mark.attrs.href)
            .replace(/\(/g, '%28')
            .replace(/\)/g, '%29');
          t = `[${t}](${safeHref})`;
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
  if (node.type === 'taskList') {
    return (node.content || []).map(astToMarkdown).join('\n');
  }
  if (node.type === 'taskItem') {
    const checked = Boolean(node.attrs?.checked);
    const body = (node.content || []).map(astToMarkdown).join('\n');
    return `- [${checked ? 'x' : ' '}] ${body}`;
  }
  if (node.type === 'listItem') {
    return (node.content || []).map(astToMarkdown).join('\n');
  }
  if (node.type === 'table') {
    return serializeTable(node);
  }
  if (node.type === 'bitable') {
    const cols: Array<{ id: string; name: string }> = Array.isArray(node.attrs?.columns)
      ? node.attrs.columns
      : [
          { id: 'col-title', name: '事项名称' },
          { id: 'col-status', name: '状态' },
        ];
    const rows: Array<{ cells?: Record<string, string> }> = Array.isArray(node.attrs?.rows)
      ? node.attrs.rows
      : [];
    const header = `| ${cols.map((c) => String(c.name || '').replace(/\|/g, '\\|')).join(' | ')} |`;
    const sep = `| ${cols.map(() => '---').join(' | ')} |`;
    const body = rows.map(
      (r) =>
        `| ${cols
          .map((c) => String(r.cells?.[c.id] || '').replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|'))
          .join(' | ')} |`,
    );
    const titlePrefix = node.attrs?.title ? `**${node.attrs.title}**\n\n` : '';
    return `${titlePrefix}${[header, sep, ...body].join('\n')}`;
  }
  if (node.type === 'codeBlock') {
    const lang = node.attrs?.language || '';
    const text = (node.content || []).map(astToMarkdown).join('');
    return `\`\`\`${lang}\n${text}\n\`\`\``;
  }
  if (node.type === 'blockquote') {
    const body = (node.content || []).map(astToMarkdown).join('\n');
    if (!body) return '> ';
    return body
      .split('\n')
      .map((line: string) => `> ${line}`)
      .join('\n');
  }
  if (node.type === 'callout') {
    const type = (node.attrs?.type || 'info').toUpperCase();
    const icon = node.attrs?.icon ? ` ${node.attrs.icon}` : '';
    const body = (node.content || []).map(astToMarkdown).join('\n');
    const lines = body ? body.split('\n') : [''];
    return `> [!${type}]${icon}\n` + lines.map((l: string) => `> ${l}`).join('\n');
  }
  if (node.type === 'image') {
    const safeAttrs = sanitizeImageAttrsForPersistence(node.attrs) || {};
    const target =
      safeAttrs.src || (safeAttrs.attachmentId ? `attachment://${safeAttrs.attachmentId}` : '');
    const alt = String(safeAttrs.alt || '').replace(/[\[\]\r\n]/g, ' ').trim();
    const title = safeAttrs.title
      ? ` "${String(safeAttrs.title).replace(/["\r\n]/g, ' ').trim()}"`
      : '';
    return `![${alt}](${target}${title})`;
  }
  if (node.content) {
    return node.content.map(astToMarkdown).join('');
  }
  return '';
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
