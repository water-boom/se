import { CalloutType } from './extensions/CalloutExtension';

const CALLOUT_DEFAULT_ICONS: Record<CalloutType, string> = {
  info: '💡',
  success: '✅',
  warning: '⚠️',
  danger: '🚨',
};

function escapeHtmlText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlAttr(raw: string): string {
  return escapeHtmlText(raw)
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHrefOrSrc(rawUrl: string, allowAttachmentScheme = false): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '#';
  const normalized = trimmed.replace(/[\u0000-\u0020]+/g, '');
  if (/^(javascript|vbscript):/i.test(normalized)) {
    return '#';
  }
  if (/^data:/i.test(normalized)) {
    if (/^data:image\/(png|jpeg|jpg|gif|webp|avif);base64,/i.test(normalized)) {
      return trimmed;
    }
    return '#';
  }
  if (allowAttachmentScheme && /^attachment:\/\/[a-zA-Z0-9_-]+$/i.test(normalized)) {
    return trimmed;
  }
  if (/^(https?:\/\/|\/|\.\/|\.\.\/)/i.test(normalized)) {
    return trimmed;
  }
  return '#';
}

function extractCodeBlocks(md: string): { processed: string; codeBlocks: string[] } {
  const codeBlocks: string[] = [];
  const processed = md.replace(
    /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g,
    (_, lang, code) => {
      const idx = codeBlocks.length;
      const safeLang = (lang || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const escapedCode = escapeHtmlText(code).trimEnd();
      codeBlocks.push(`<pre><code class="language-${safeLang}">${escapedCode}</code></pre>`);
      return `__CODE_BLOCK_${idx}__`;
    },
  );
  return { processed, codeBlocks };
}

function resolveCalloutType(rawType: string): CalloutType {
  const normalized = rawType.toLowerCase();
  if (['success', 'tip'].includes(normalized)) return 'success';
  if (['warning', 'caution', 'important'].includes(normalized)) return 'warning';
  if (['danger'].includes(normalized)) return 'danger';
  return 'info';
}

function formatInlineText(rawText: string): string {
  const tokens: string[] = [];
  let text = rawText;

  text = text.replace(/`([^`\r\n]+)`/g, (_, code: string) => {
    const idx = tokens.length;
    tokens.push(`<code>${escapeHtmlText(code)}</code>`);
    return `__INLINE_TOKEN_${idx}__`;
  });

  text = text.replace(
    /!\[((?:[^[\]\r\n]|\[[^[\]\r\n]*\])*)\]\(([^\s)]+)(?:\s+"([^"]*)")?\)/g,
    (_, alt: string, rawUrl: string, title?: string) => {
      const idx = tokens.length;
      const safeSrc = escapeHtmlAttr(sanitizeHrefOrSrc(rawUrl, true));
      const safeAlt = escapeHtmlAttr(alt);
      const titleAttr = title ? ` title="${escapeHtmlAttr(title)}"` : '';
      tokens.push(
        `<img src="${safeSrc}" alt="${safeAlt}"${titleAttr} class="my-4 max-w-full rounded-lg border border-[rgba(55,53,47,0.1)] shadow-xs" />`,
      );
      return `__INLINE_TOKEN_${idx}__`;
    },
  );

  text = text.replace(
    /\[((?:[^[\]\r\n]|\[[^[\]\r\n]*\])+)\]\(([^)\s]+)\)/g,
    (_, label: string, url: string) => {
      const idx = tokens.length;
      const safeHref = escapeHtmlAttr(sanitizeHrefOrSrc(url, false));
      tokens.push(`<a href="${safeHref}" rel="noopener noreferrer">${escapeHtmlText(label)}</a>`);
      return `__INLINE_TOKEN_${idx}__`;
    },
  );

  text = escapeHtmlText(text);
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  return text.replace(/__INLINE_TOKEN_(\d+)__/g, (_, idx) => tokens[Number(idx)] ?? '');
}

function extractCallouts(md: string): { processed: string; callouts: string[] } {
  const callouts: string[] = [];
  const processed = md.replace(
    /(?:^|\n)>\s*\[!(INFO|SUCCESS|WARNING|DANGER|NOTE|TIP|IMPORTANT|CAUTION)\](?:\s+([^\n]+))?\r?\n((?:>[^\n]*(?:\r?\n|$))*)/gi,
    (_, typeMatch, customIcon, bodyLines) => {
      const type = resolveCalloutType(typeMatch);
      const icon = escapeHtmlText((customIcon || '').trim() || CALLOUT_DEFAULT_ICONS[type] || '💡');

      const cleanedLines = (bodyLines || '')
        .split(/\r?\n/)
        .map((l: string) => l.replace(/^>\s?/, ''))
        .filter((l: string) => l.trim().length > 0);

      const contentHtml =
        cleanedLines.length > 0
          ? cleanedLines.map((l: string) => `<p>${formatInlineText(l)}</p>`).join('')
          : '<p></p>';

      const idx = callouts.length;
      callouts.push(
        `<div class="syncnote-callout callout-${type}" data-type="callout" data-callout-type="${type}"><div class="callout-icon" contenteditable="false">${icon}</div><div class="callout-content">${contentHtml}</div></div>`,
      );
      return `\n__CALLOUT_${idx}__\n`;
    },
  );
  return { processed, callouts };
}

function formatMarkdownLines(lines: string[]): string[] {
  const result: string[] = [];
  let inList = false;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) {
      if (inList) {
        result.push('</ul>');
        inList = false;
      }
      continue;
    }

    if (rawLine.startsWith('__CODE_BLOCK_') || rawLine.startsWith('__CALLOUT_')) {
      if (inList) {
        result.push('</ul>');
        inList = false;
      }
      result.push(rawLine);
      continue;
    }

    if (rawLine.startsWith('- ') || rawLine.startsWith('* ')) {
      if (!inList) {
        result.push('<ul>');
        inList = true;
      }
      result.push(`<li>${formatInlineText(rawLine.slice(2))}</li>`);
      continue;
    } else if (inList) {
      result.push('</ul>');
      inList = false;
    }

    if (rawLine.startsWith('### ')) {
      result.push(`<h3>${formatInlineText(rawLine.slice(4))}</h3>`);
    } else if (rawLine.startsWith('## ')) {
      result.push(`<h2>${formatInlineText(rawLine.slice(3))}</h2>`);
    } else if (rawLine.startsWith('# ')) {
      result.push(`<h1>${formatInlineText(rawLine.slice(2))}</h1>`);
    } else if (rawLine.startsWith('> ')) {
      result.push(`<blockquote><p>${formatInlineText(rawLine.slice(2))}</p></blockquote>`);
    } else {
      result.push(`<p>${formatInlineText(rawLine)}</p>`);
    }
  }

  if (inList) {
    result.push('</ul>');
  }

  return result;
}

export function markdownToHtml(md: string): string {
  if (!md) return '<p></p>';

  const { processed: codeProcessed, codeBlocks } = extractCodeBlocks(md);
  const { processed: calloutProcessed, callouts } = extractCallouts(codeProcessed);

  const lines = calloutProcessed.split('\n');
  const formattedLines = formatMarkdownLines(lines);

  let finalHtml = formattedLines.join('');
  finalHtml = finalHtml.replace(/__CODE_BLOCK_(\d+)__/g, (_, idx) => codeBlocks[Number(idx)] ?? '');
  finalHtml = finalHtml.replace(/__CALLOUT_(\d+)__/g, (_, idx) => callouts[Number(idx)] ?? '');

  return finalHtml;
}
