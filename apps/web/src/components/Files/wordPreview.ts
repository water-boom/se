import { unzipSync } from 'fflate';

const maxChars = 500000;

const skippedTags = new Set([
  'instrText',
  'delText',
  'del',
  'moveFrom',
  'fldData',
  'binData',
  'Fallback',
  'pict',
  'proofErr',
  'bookmarkStart',
  'bookmarkEnd',
  'pPr',
  'rPr',
  'tblPr',
  'tblGrid',
  'tcPr',
  'trPr',
  'sectPr',
]);

function elementChildren(node: Element): Element[] {
  return Array.from(node.children || []);
}

export function extractDocxXmlText(root: Element): string {
  let totalLength = 0;

  function collect(node: Element): string {
    if (totalLength > maxChars) return '';
    const tag = node.localName;
    if (skippedTags.has(tag)) return '';

    if (tag === 't') {
      const value = node.textContent || '';
      totalLength += value.length;
      return value;
    }
    if (tag === 'tab') {
      totalLength += 1;
      return '\t';
    }
    if (tag === 'br' || tag === 'cr') {
      totalLength += 1;
      return '\n';
    }
    if (tag === 'noBreakHyphen') {
      totalLength += 1;
      return '-';
    }

    if (tag === 'tr') {
      const cells: string[] = [];
      for (const child of elementChildren(node)) {
        if (totalLength > maxChars) break;
        if (child.localName === 'tc') {
          cells.push(collect(child).replace(/^\n+|\n+$/g, ''));
        }
      }
      if (cells.length > 0) {
        const line = cells.join('\t') + '\n';
        totalLength += 1;
        return line;
      }
    }

    let out = '';
    for (const child of elementChildren(node)) {
      if (totalLength > maxChars) break;
      out += collect(child);
    }

    if (tag === 'p') {
      totalLength += 1;
      return out + '\n';
    }
    return out;
  }

  const raw = collect(root)
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!raw) throw new Error('未找到可预览的正文，请下载后查看。');

  const nonWhitespace = raw.replace(/\s+/g, '');
  const replacementCount = (nonWhitespace.match(/\uFFFD/g) || []).length;
  if (nonWhitespace.length > 0 && replacementCount / nonWhitespace.length > 0.02) {
    throw new Error('文件内容无法解码为可读正文，请下载后用本地应用打开。');
  }

  return raw.length > maxChars ? raw.slice(0, maxChars) + '\n… 请下载查看完整文件。' : raw;
}

function docxText(bytes: Uint8Array): string {
  const path = 'word/document.xml';
  const xml = unzipSync(bytes, { filter: (f) => f.name === path && f.originalSize <= 12 * 1024 * 1024 })[
    path
  ];
  if (!xml) throw new Error('无法读取 Word 正文，请下载后用本地应用打开。');
  const source = new TextDecoder().decode(xml);
  if (source.includes('<!DOCTYPE')) throw new Error('不支持此 XML');
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('无效的 XML');
  return extractDocxXmlText(doc.documentElement);
}

export function wordText(bytes: Uint8Array): string {
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('仅支持标准 .docx 格式预览，旧版 .doc 或加密文档请下载后用本地应用打开。');
  }
  return docxText(bytes);
}
