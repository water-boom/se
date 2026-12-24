export function isExpiringAttachmentUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  return (
    url.includes('X-Amz-Signature=') ||
    url.includes('X-Amz-Credential=') ||
    url.includes('X-Amz-Expires=') ||
    url.includes('downloadSignature=') ||
    url.includes('uploadSignature=') ||
    url.includes('ticket=') ||
    /\/attachments\/[^/]+\/content\b/.test(url) ||
    url.startsWith('attachment://')
  );
}

export function sanitizeImageAttrsForPersistence(
  attrs: Record<string, any> | undefined,
): Record<string, any> | undefined {
  if (!attrs) return attrs;
  if (attrs.attachmentId && typeof attrs.src === 'string' && isExpiringAttachmentUrl(attrs.src)) {
    const cleaned = { ...attrs };
    delete cleaned.src;
    return cleaned;
  }
  return attrs;
}

function serializeTable(node: any): string {
  const rows: any[] = Array.isArray(node.content) ? node.content : [];
  if (rows.length === 0) return '';
  const matrix = rows.map((row) =>
    (Array.isArray(row?.content) ? row.content : []).map((cell: any) =>
      ((Array.isArray(cell?.content) ? cell.content : [])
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
  if (!node || typeof node !== 'object') return '';
  const children: any[] = Array.isArray(node.content) ? node.content : [];
  if (node.type === 'doc') {
    return children.map(astToMarkdown).join('\n\n');
  }
  if (node.type === 'paragraph') {
    return children.map(astToMarkdown).join('');
  }
  if (node.type === 'heading') {
    const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 1));
    const prefix = '#'.repeat(level) + ' ';
    const text = children.map(astToMarkdown).join('');
    return prefix + text;
  }
  if (node.type === 'horizontalRule') {
    return '---';
  }
  if (node.type === 'hardBreak') {
    return '\n';
  }
  if (node.type === 'text') {
    let t = node.text || '';
    if (Array.isArray(node.marks)) {
      for (const mark of node.marks) {
        if (!mark) continue;
        if (mark.type === 'bold') t = `**${t}**`;
        if (mark.type === 'italic') t = `*${t}*`;
        if (mark.type === 'strike') t = `~~${t}~~`;
        if (mark.type === 'underline') t = `${t}`;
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
    return children.map((li: any) => `- ${astToMarkdown(li)}`).join('\n');
  }
  if (node.type === 'orderedList') {
    return children.map((li: any, idx: number) => `${idx + 1}. ${astToMarkdown(li)}`).join('\n');
  }
  if (node.type === 'taskList') {
    return children.map(astToMarkdown).join('\n');
  }
  if (node.type === 'taskItem') {
    const checked = Boolean(node.attrs?.checked);
    const body = children.map(astToMarkdown).join('\n');
    return `- [${checked ? 'x' : ' '}] ${body}`;
  }
  if (node.type === 'listItem') {
    return children.map(astToMarkdown).join('\n');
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
    const text = children.map(astToMarkdown).join('');
    const runs: string[] = String(text).match(/`+/g) || [];
    const maxRun = runs.reduce((max: number, run: string) => Math.max(max, run.length), 0);
    const fence = '`'.repeat(Math.max(3, maxRun + 1));
    return `${fence}${lang}\n${text}\n${fence}`;
  }
  if (node.type === 'blockquote') {
    const body = children.map(astToMarkdown).join('\n');
    if (!body) return '> ';
    return body
      .split('\n')
      .map((line: string) => `> ${line}`)
      .join('\n');
  }
  if (node.type === 'callout') {
    const type = (node.attrs?.type || 'info').toUpperCase();
    const icon = node.attrs?.icon ? ` ${node.attrs.icon}` : '';
    const body = children.map(astToMarkdown).join('\n');
    const lines = body ? body.split('\n') : [''];
    return `> [!${type}]${icon}\n` + lines.map((l: string) => `> ${l}`).join('\n');
  }
  if (node.type === 'attachmentFile') {
    const name = String(node.attrs?.filename || '附件').replace(/[\[\]\r\n]/g, ' ').trim();
    const id = node.attrs?.attachmentId;
    return typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id) ? `[${name}](attachment://${id})` : name;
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
  return children.map(astToMarkdown).join('');
}
