import { CalloutType } from './extensions/CalloutExtension';

const CALLOUT_DEFAULT_ICONS: Record<CalloutType, string> = {
  info: '💡',
  success: '✅',
  warning: '⚠️',
  danger: '🚨',
};

function extractCodeBlocks(md: string): { processed: string; codeBlocks: string[] } {
  const codeBlocks: string[] = [];
  const processed = md.replace(
    /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g,
    (_, lang, code) => {
      const idx = codeBlocks.length;
      const escapedCode = code
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      codeBlocks.push(
        `<pre><code class="language-${lang}">${escapedCode.trimEnd()}</code></pre>`,
      );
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

function formatInlineText(text: string): string {
  return text
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/`(.*?)`/g, '<code>$1</code>');
}

function extractCallouts(md: string): { processed: string; callouts: string[] } {
  const callouts: string[] = [];
  const processed = md.replace(
    /(?:^|\n)>\s*\[!(INFO|SUCCESS|WARNING|DANGER|NOTE|TIP|IMPORTANT|CAUTION)\](?:\s+([^\n]+))?\r?\n((?:>[^\n]*(?:\r?\n|$))*)/gi,
    (_, typeMatch, customIcon, bodyLines) => {
      const type = resolveCalloutType(typeMatch);
      const icon = (customIcon || '').trim() || CALLOUT_DEFAULT_ICONS[type] || '💡';

      const cleanedLines = (bodyLines || '')
        .split(/\r?\n/)
        .map((l: string) => l.replace(/^>\s?/, ''))
        .filter((l: string) => l.trim().length > 0);

      const contentHtml = cleanedLines.length > 0
        ? cleanedLines.map((l: string) => `<p>${formatInlineText(l)}</p>`).join('')
        : '<p></p>';

      const idx = callouts.length;
      callouts.push(
        `<div class="syncnote-callout callout-${type}" data-type="callout" data-callout-type="${type}"><div class="callout-icon" contenteditable="false">${icon}</div><div class="callout-content">${contentHtml}</div></div>`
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
    let line = lines[i].trim();
    if (!line) {
      if (inList) {
        result.push('</ul>');
        inList = false;
      }
      continue;
    }

    if (line.startsWith('__CODE_BLOCK_') || line.startsWith('__CALLOUT_')) {
      if (inList) {
        result.push('</ul>');
        inList = false;
      }
      result.push(line);
      continue;
    }

    line = line.replace(
      /!\[(.*?)\]\((.*?)(?:\s+"(.*?)")?\)/g,
      '<img src="$2" alt="$1" class="my-4 max-w-full rounded-lg border border-[rgba(55,53,47,0.1)] shadow-xs" />',
    );
    line = formatInlineText(line);

    if (line.startsWith('- ') || line.startsWith('* ')) {
      if (!inList) {
        result.push('<ul>');
        inList = true;
      }
      result.push(`<li>${line.slice(2)}</li>`);
      continue;
    } else if (inList) {
      result.push('</ul>');
      inList = false;
    }

    if (line.startsWith('### ')) {
      result.push(`<h3>${line.slice(4)}</h3>`);
    } else if (line.startsWith('## ')) {
      result.push(`<h2>${line.slice(3)}</h2>`);
    } else if (line.startsWith('# ')) {
      result.push(`<h1>${line.slice(2)}</h1>`);
    } else if (line.startsWith('> ')) {
      result.push(`<blockquote><p>${line.slice(2)}</p></blockquote>`);
    } else {
      result.push(`<p>${line}</p>`);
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
  finalHtml = finalHtml.replace(/__CODE_BLOCK_(\d+)__/g, (_, idx) => codeBlocks[Number(idx)]);
  finalHtml = finalHtml.replace(/__CALLOUT_(\d+)__/g, (_, idx) => callouts[Number(idx)]);

  return finalHtml;
}
